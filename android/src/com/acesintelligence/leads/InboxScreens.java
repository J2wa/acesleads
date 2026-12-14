package com.acesintelligence.leads;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.text.InputType;
import android.text.TextUtils;
import android.util.Patterns;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import static com.acesintelligence.leads.MainActivity.json;
import static com.acesintelligence.leads.MainActivity.rows;
import static com.acesintelligence.leads.MainActivity.text;
import static com.acesintelligence.leads.MainActivity.value;

final class InboxScreens {
    private static final String[] FILTERS = {"Inbox", "Unread", "Starred", "Archived"};
    private final MainActivity app;
    private final AppUi ui;
    private final WorkspaceScreens controls;
    private List<JSONObject> messages;
    private int filter;
    private String searchText = "";

    InboxScreens(MainActivity app) {
        this.app = app;
        ui = app.ui;
        controls = new WorkspaceScreens(app);
    }

    void clear() {
        messages = null;
        filter = 0;
        searchText = "";
    }

    void load(boolean refresh) {
        if (messages != null && !refresh) {
            list();
            return;
        }
        app.loading(app.content, "Loading your inbox…", null);
        app.request(() -> app.api.get("/api/mail"), data -> {
            messages = rows(data, "emails");
            if (app.isInbox()) list();
        }, message -> {
            if (app.isInbox()) app.loading(app.content, message, () -> load(true));
        });
    }

    private void list() {
        LinearLayout parent = app.content;
        LinearLayout actions = ui.row();
        int unread = 0;
        for (JSONObject row : messages) {
            if (text(row, "status").equals("unread")) unread++;
        }
        actions.addView(ui.text(unread + " unread", 14, AppUi.MUTED, true),
                new LinearLayout.LayoutParams(0, -2, 1));
        actions.addView(ui.button("New message", true, () -> compose(null)));
        parent.addView(actions);
        ui.gap(parent, 10);

        EditText search = controls.searchField(parent, "Search sender or subject");
        search.setText(searchText);
        LinearLayout filters = ui.row();
        parent.addView(filters);
        ui.gap(parent, 10);
        LinearLayout cards = ui.column();
        parent.addView(cards);

        renderFilters(filters, cards, search);
        WorkspaceScreens.filterInput(search, query -> {
            searchText = query;
            listMessages(cards, query);
        });
    }

    private void renderFilters(LinearLayout parent, LinearLayout cards, EditText search) {
        parent.removeAllViews();
        for (int index = 0; index < FILTERS.length; index++) {
            int choice = index;
            TextView button = ui.button(FILTERS[index], filter == index, () -> {
                filter = choice;
                renderFilters(parent, cards, search);
                listMessages(cards, value(search));
            });
            button.setTextSize(12);
            button.setPadding(ui.dp(4), 0, ui.dp(4), 0);
            button.setSelected(filter == index);
            ui.addWeighted(parent, button);
        }
    }

    private void listMessages(LinearLayout cards, String query) {
        List<JSONObject> filtered = new ArrayList<>();
        for (JSONObject mail : messages) {
            String status = text(mail, "status");
            if ((filter == 3) != status.equals("archived")) continue;
            if (filter == 1 && !status.equals("unread")) continue;
            if (filter == 2 && !mail.optBoolean("starred")) continue;
            if (WorkspaceScreens.matches(query, sender(mail), text(mail, "from_email"), subject(mail))) filtered.add(mail);
        }
        controls.showPage(cards, filtered, 35, mail -> messageCard(cards, mail), "No matching messages.");
    }

    private void messageCard(LinearLayout parent, JSONObject mail) {
        LinearLayout card = ui.card(parent);
        LinearLayout header = ui.row();
        boolean unread = text(mail, "status").equals("unread");
        TextView from = ui.text(sender(mail), 14, unread ? AppUi.BLUE : AppUi.MUTED, unread);
        from.setMaxLines(1);
        from.setEllipsize(TextUtils.TruncateAt.END);
        header.addView(from, new LinearLayout.LayoutParams(0, -2, 1));
        header.addView(ui.text(messageDate(mail), 12, AppUi.MUTED, false));
        card.addView(header);
        String title = subject(mail);
        card.addView(ui.text(mail.optBoolean("starred") ? "★  " + title : title, 17, AppUi.INK, true));
        String preview = MailText.body(text(mail, "snippet"), "").replace('\n', ' ');
        if (!preview.isEmpty()) {
            TextView snippet = ui.text(preview, 14, AppUi.MUTED, false);
            snippet.setMaxLines(2);
            snippet.setEllipsize(TextUtils.TruncateAt.END);
            card.addView(snippet);
        }
        card.setMinimumHeight(ui.dp(64));
        card.setOnClickListener(view -> read(mail));
        card.setFocusable(true);
        if (unread) card.setContentDescription("Unread from " + sender(mail) + ", " + title);
    }

    private void read(JSONObject mail) {
        app.begin("Message", () -> app.select(3), false);
        LinearLayout parent = app.content;
        LinearLayout header = ui.card(parent);
        header.addView(ui.text(subject(mail), 22, AppUi.INK, true));
        ui.gap(header, 8);
        header.addView(ui.text(sender(mail), 16, AppUi.INK, true));
        if (!sender(mail).equals(text(mail, "from_email"))) {
            controls.paragraph(header, "", text(mail, "from_email"));
        }
        controls.paragraph(header, "To", text(mail, "to_email"));
        controls.paragraph(header, "Received", messageDate(mail));
        JSONObject company = app.find("companies", text(mail, "company_id"));
        if (company != null) {
            ui.gap(header, 9);
            header.addView(ui.button(text(company, "name"), false, () -> controls.company(company, () -> read(mail))));
        }

        LinearLayout actions = ui.row();
        ui.addWeighted(actions, ui.button("Reply", true, () -> compose(mail)));
        ui.addWeighted(actions, ui.button("More", false, () -> messageActions(mail, header)));
        parent.addView(actions);
        ui.gap(parent, 10);

        LinearLayout message = ui.card(parent);
        TextView body = ui.text("Preparing message…", 16, AppUi.INK, false);
        body.setTextIsSelectable(true);
        body.setLineSpacing(ui.dp(4), 1.2f);
        message.addView(body);
        app.network.execute(() -> {
            String plain = MailText.body(text(mail, "text_body"), text(mail, "html_body"));
            app.runOnUiThread(() -> {
                if (body.isAttachedToWindow()) body.setText(plain.isEmpty() ? "This message has no readable body." : plain);
            });
        });

        List<JSONObject> attachments = rows(mail, "attachments");
        if (!attachments.isEmpty()) {
            controls.heading(parent, "Attachments");
            LinearLayout card = ui.card(parent);
            for (JSONObject item : attachments) controls.paragraph(card, "", text(item, "filename"));
        }
    }

    private void messageActions(JSONObject mail, View screen) {
        boolean unread = text(mail, "status").equals("unread");
        boolean archived = text(mail, "status").equals("archived");
        boolean starred = mail.optBoolean("starred");
        String[] labels = {unread ? "Mark as read" : "Mark as unread",
                starred ? "Remove star" : "Star message", archived ? "Move to inbox" : "Archive message"};
        JSONObject[] patches = {json("status", unread ? "read" : "unread"), json("starred", !starred),
                json("status", archived ? "read" : "archived")};
        new AlertDialog.Builder(app).setTitle("Message actions").setItems(labels, (dialog, which) ->
                app.request(() -> app.api.request("PATCH", "/api/mail/" + Uri.encode(text(mail, "id")), patches[which]),
                        data -> {
                            JSONObject updated = data.optJSONObject("email");
                            if (updated == null) return;
                            for (int index = 0; index < messages.size(); index++) {
                                if (text(messages.get(index), "id").equals(text(updated, "id"))) {
                                    messages.set(index, updated);
                                    break;
                                }
                            }
                            if (screen.isAttachedToWindow()) read(updated);
                        }, app::notice)).show();
    }

    private void compose(JSONObject mail) {
        String initialTo = text(mail, "reply_to").trim();
        if (!Patterns.EMAIL_ADDRESS.matcher(initialTo).matches()) initialTo = text(mail, "from_email");
        String initialSubject = mail == null ? "" : subject(mail);
        if (mail != null && !initialSubject.matches("(?is)^re\\s*:.*")) initialSubject = "Re: " + initialSubject;
        app.begin(mail == null ? "New message" : "Reply", null, false);
        LinearLayout card = ui.card(app.content);
        EditText to = labeledField(card, "To", initialTo, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText subject = labeledField(card, "Subject", initialSubject, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        EditText body = labeledField(card, "Message", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        body.setGravity(Gravity.TOP | Gravity.START);
        body.setMinLines(7);
        TextView status = ui.text("", 14, AppUi.RED, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        card.addView(status);
        JSONObject settings = app.workspace.optJSONObject("settings");
        if (settings != null && settings.optBoolean("has_gemini_key")) {
            TextView polish = ui.button("Polish draft", false, () -> {});
            polish.setOnClickListener(view -> polish(mail, subject, body, polish, status));
            card.addView(polish);
            ui.gap(card, 8);
        }
        Runnable close = () -> {
            Runnable leave = mail == null ? () -> app.select(3) : () -> read(mail);
            if (value(to).equals(to.getTag()) && value(subject).equals(subject.getTag()) && value(body).isEmpty()) {
                leave.run();
                return;
            }
            new AlertDialog.Builder(app).setMessage("Discard this draft?")
                    .setNegativeButton("Keep editing", null)
                    .setPositiveButton("Discard", (dialog, which) -> leave.run())
                    .show();
        };
        app.setBackAction(close);
        LinearLayout buttons = ui.row();
        ui.addWeighted(buttons, ui.button("Cancel", false, close));
        ui.addWeighted(buttons, ui.button("Open email app", true, () -> openMailApp(to, subject, body, status)));
        card.addView(buttons);
        ui.gap(card, 8);
        card.addView(ui.button("Copy draft", false, () -> copyDraft(to, subject, body)));
    }

    private void polish(JSONObject mail, EditText subject, EditText body, TextView button, TextView status) {
        String original = value(body);
        String originalSubject = value(subject);
        if (original.isEmpty()) {
            status.setText("Write a message before polishing the draft.");
            return;
        }
        button.setEnabled(false);
        button.setText("Polishing…");
        status.setText("");
        JSONObject input = json("channel", "email", "company_id", text(mail, "company_id"),
                "contact_id", text(mail, "contact_id"), "contact_name", text(mail, "from_name"),
                "draft_subject", originalSubject, "draft_body", original,
                "extra_instructions", "Return the message in plain text without HTML or Markdown.");
        app.request(() -> app.api.request("POST", "/api/ai/rephrase-email", input), result -> {
            button.setEnabled(true);
            button.setText("Polish draft");
            if (!button.isAttachedToWindow()) return;
            JSONObject draft = result.optJSONObject("generated");
            String updated = MailText.draft(text(draft, "body"));
            if (updated.isEmpty()) {
                status.setText("The draft service returned an empty message.");
                return;
            }
            if (!value(body).equals(original) || !value(subject).equals(originalSubject)) {
                status.setText("Your edits were kept. Polish again to revise this version.");
                return;
            }
            String updatedSubject = text(draft, "subject");
            if (!updatedSubject.isEmpty()) subject.setText(updatedSubject);
            body.setText(updated);
        }, message -> {
            button.setEnabled(true);
            button.setText("Polish draft");
            status.setText(message);
        });
    }

    private void openMailApp(EditText to, EditText subject, EditText body, TextView status) {
        String recipient = value(to);
        String headline = value(subject).replace('\r', ' ').replace('\n', ' ');
        String message = value(body);
        if (!Patterns.EMAIL_ADDRESS.matcher(recipient).matches()) {
            status.setText("Enter a valid recipient email address.");
            return;
        }
        if (headline.isEmpty() || message.isEmpty()) {
            status.setText("Enter a subject and a message.");
            return;
        }
        app.hideKeyboard();
        Uri uri = Uri.parse("mailto:" + Uri.encode(recipient, "@")
                + "?subject=" + Uri.encode(headline) + "&body=" + Uri.encode(message));
        try {
            app.startActivity(new Intent(Intent.ACTION_SENDTO, uri));
            status.setText("");
        } catch (ActivityNotFoundException ignored) {
            status.setText("No email app is installed. You can copy the draft.");
        }
    }

    private void copyDraft(EditText to, EditText subject, EditText body) {
        android.content.ClipboardManager clipboard = app.getSystemService(android.content.ClipboardManager.class);
        android.content.ClipData clip = android.content.ClipData.newPlainText("Email draft",
                "To: " + value(to) + "\nSubject: " + value(subject) + "\n\n" + body.getText());
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            android.os.PersistableBundle extras = new android.os.PersistableBundle();
            extras.putBoolean(android.content.ClipDescription.EXTRA_IS_SENSITIVE, true);
            clip.getDescription().setExtras(extras);
        }
        clipboard.setPrimaryClip(clip);
        app.notice("Draft copied.");
    }

    private EditText labeledField(LinearLayout card, String label, String value, int input) {
        controls.heading(card, label);
        EditText field = ui.field(label, value, input);
        field.setTag(value);
        if (!label.equals("Message")) field.setSingleLine(true);
        card.addView(field);
        return field;
    }

    private static String subject(JSONObject mail) {
        String subject = text(mail, "subject").trim();
        return subject.isEmpty() ? "(No subject)" : subject;
    }

    private static String sender(JSONObject mail) {
        String name = text(mail, "from_name");
        String address = text(mail, "from_email");
        return name.isEmpty() ? (address.isEmpty() ? "Unknown sender" : address) : name;
    }

    private static String messageDate(JSONObject mail) {
        String received = text(mail, "received_at");
        return received.length() >= 10 ? WorkspaceScreens.day(received.substring(0, 10)) : received;
    }
}
