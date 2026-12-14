package com.acesintelligence.leads;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.parser.Parser;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class MailText {
    private static final Pattern HTML = Pattern.compile(
            "(?is)<!doctype\\s+html|<(?:html|body|table|style|head)(?:[\\s>])|<(p|div|span|a|blockquote|li|h[1-6])\\b[^>]*>.*?</\\1\\s*>|<br\\s*/?>|^\\s*<(?:p|div|span|img|a)\\s+[^>]*>");
    private static final Pattern QUOTED_PRINTABLE = Pattern.compile(
            "(?i)(?:=3D|=20(?=\\s|$)|=0[AD]|(?:=[C-F][0-9A-F])(?:=[89AB][0-9A-F])+|=\\r?\\n)");
    private static final Pattern HEX_RUN = Pattern.compile("(?i)(?:=[0-9a-f]{2})+");
    private static final Pattern MIME_HEADER = Pattern.compile(
            "(?i)^(?:MIME-Version|Content-Type|Content-Transfer-Encoding|Content-Disposition|Content-ID):.*");

    private MailText() {}

    static String body(String plain, String html) {
        String text = cleanMime(plain);
        String unescaped = text.contains("&lt;") ? Parser.unescapeEntities(text, false) : text;
        if (HTML.matcher(unescaped).find()) {
            text = htmlText(unescaped);
        }
        if (!text.isEmpty()) return text;
        String htmlSource = cleanMime(html);
        if (htmlSource.contains("&lt;")) {
            String decoded = Parser.unescapeEntities(htmlSource, false);
            if (HTML.matcher(decoded).find() && !HTML.matcher(htmlSource).find()) htmlSource = decoded;
        }
        return htmlText(htmlSource);
    }

    static String draft(String input) {
        String content = input.trim();
        if (content.startsWith("```") && content.endsWith("```")) {
            int openingLine = content.indexOf('\n');
            if (openingLine >= 0) content = content.substring(openingLine + 1, content.length() - 3);
        }
        return body(content, "").replaceAll("\\*\\*([^*]+)\\*\\*", "$1");
    }

    private static String cleanMime(String input) {
        if (input == null || input.isEmpty()) return "";
        String text = input.replace("\r\n", "\n").replace('\r', '\n');
        String[] parts = text.split("\n\n", 2);
        if (parts.length == 2 && MIME_HEADER.matcher(parts[0].split("\n", 2)[0]).matches()) {
            text = parts[1];
        }
        if (QUOTED_PRINTABLE.matcher(text).find()) {
            text = text.replaceAll("=\n", "");
            Matcher matcher = HEX_RUN.matcher(text);
            StringBuffer result = new StringBuffer();
            while (matcher.find()) {
                String run = matcher.group();
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                for (int index = 1; index < run.length(); index += 3) {
                    bytes.write(Integer.parseInt(run.substring(index, index + 2), 16));
                }
                String decoded = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                if (decoded.indexOf('\uFFFD') >= 0) decoded = new String(bytes.toByteArray(), StandardCharsets.ISO_8859_1);
                matcher.appendReplacement(result, Matcher.quoteReplacement(decoded));
            }
            matcher.appendTail(result);
            text = result.toString();
        }
        return tidy(text);
    }

    private static String htmlText(String source) {
        Document document = Jsoup.parse(source);
        document.select("head, script, style, noscript, template, svg, iframe, object, [hidden], [style~=(?i)display\\s*:\\s*none]").remove();
        StringBuilder text = new StringBuilder();
        append(document.body(), text);
        return tidy(text.toString());
    }

    private static void append(Node node, StringBuilder text) {
        if (node instanceof TextNode) {
            text.append(((TextNode) node).text());
            return;
        }
        if (!(node instanceof Element)) return;
        Element element = (Element) node;
        String tag = element.normalName();
        boolean block = element.tag().isBlock();
        if (block && text.length() > 0 && text.charAt(text.length() - 1) != '\n') text.append('\n');
        if (tag.equals("br")) text.append('\n');
        if (tag.equals("li")) text.append("• ");
        if (tag.equals("pre")) {
            text.append(element.wholeText());
        } else {
            for (Node child : node.childNodes()) append(child, text);
        }
        if (tag.equals("a")) {
            String link = element.attr("href").trim();
            if (link.regionMatches(true, 0, "https://", 0, 8) && !link.equals(element.text())) {
                text.append(" (").append(link).append(')');
            }
        }
        if (tag.equals("td") || tag.equals("th")) text.append(' ');
        if (block) text.append(tag.equals("p") ? "\n\n" : "\n");
    }

    private static String tidy(String text) {
        return text.replace('\u00a0', ' ').replace("\u0000", "")
                .replaceAll("[ \t]+\n", "\n").replaceAll("\n{3,}", "\n\n").trim();
    }
}
