package com.acesintelligence.leads;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.net.Uri;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONObject;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

import static com.acesintelligence.leads.MainActivity.json;
import static com.acesintelligence.leads.MainActivity.rows;
import static com.acesintelligence.leads.MainActivity.text;
import static com.acesintelligence.leads.MainActivity.value;

final class WorkspaceScreens {
    private static final String[] STAGES = {
        "new", "qualified", "contacted", "in_discussion", "proposal_pilot", "won", "lost"
    };
    private static final String[] LABELS = {
        "New", "Qualified", "Contacted", "In discussion", "Proposal or pilot", "Won", "Lost"
    };
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.US);

    private final MainActivity app;
    private final AppUi ui;
    private String stage = "";
    private String owner = "";

    WorkspaceScreens(MainActivity app) {
        this.app = app;
        ui = app.ui;
    }

    void clear() {
        stage = "";
        owner = "";
    }

    void myWork() {
        LinearLayout content = app.content;
        String today = LocalDate.now().toString();
        String me = text(app.workspace.optJSONObject("currentUser"), "id");
        List<JSONObject> work = new ArrayList<>();
        for (JSONObject item : rows(app.workspace, "opportunities")) {
            String itemStage = text(item, "stage");
            if (!me.equals(text(item, "owner_id")) || !active(itemStage)) continue;
            String paused = text(item, "paused_until");
            if (paused.compareTo(today) > 0) continue;
            work.add(item);
        }
        work.sort(Comparator.comparing(item -> text(item, "next_action_date")));
        group(content, "Overdue", work, date -> !date.isEmpty() && date.compareTo(today) < 0);
        group(content, "Due today", work, today::equals);
        group(content, "Upcoming", work, date -> date.compareTo(today) > 0);
        group(content, "Missing a due date", work, String::isEmpty);
        if (work.isEmpty()) content.addView(ui.text("You have no active follow-ups assigned.", 16, AppUi.MUTED, false));
    }

    private void group(LinearLayout parent, String title, List<JSONObject> items, java.util.function.Predicate<String> include) {
        boolean shown = false;
        for (JSONObject item : items) {
            if (!include.test(text(item, "next_action_date"))) continue;
            if (!shown) {
                heading(parent, title);
                shown = true;
            }
            opportunityCard(parent, item);
        }
    }

    void companies() {
        LinearLayout parent = app.content;
        EditText search = searchField(parent, "Search companies");
        LinearLayout list = ui.column();
        parent.addView(list);
        filterInput(search, query -> {
            List<JSONObject> filtered = new ArrayList<>();
            for (JSONObject item : rows(app.workspace, "companies")) {
                if (matches(query, text(item, "name"), text(item, "domain"), text(item, "industry"))) filtered.add(item);
            }
            showPage(list, filtered, 35, item -> {
                LinearLayout card = ui.card(list);
                card.addView(ui.text(text(item, "name"), 17, AppUi.INK, true));
                String industry = text(item, "industry");
                if (!industry.isEmpty()) card.addView(ui.text(industry, 14, AppUi.MUTED, false));
                ui.gap(card, 8);
                card.addView(ui.button("Open company", false, () -> company(item, app::backToTab)));
            }, "No matching companies.");
        });
    }

    void company(JSONObject item, Runnable back) {
        app.begin("Company", back, false);
        LinearLayout parent = app.content;
        LinearLayout intro = ui.card(parent);
        intro.addView(ui.text(text(item, "name"), 24, AppUi.INK, true));
        paragraph(intro, "Industry", text(item, "industry"));
        paragraph(intro, "Website", text(item, "website"));
        paragraph(intro, "Owner", text(app.find("team", text(item, "owner_id")), "full_name"));
        paragraph(intro, "Buying signal", text(item, "buying_signal"));
        paragraph(intro, "Proposed pitch", text(item, "proposed_pitch"));
        String id = text(item, "id");
        heading(parent, "Contacts");
        boolean found = false;
        for (JSONObject contact : rows(app.workspace, "contacts")) {
            if (!id.equals(text(contact, "company_id"))) continue;
            found = true;
            LinearLayout card = ui.card(parent);
            card.addView(ui.text(text(contact, "full_name"), 17, AppUi.INK, true));
            paragraph(card, "Role", text(contact, "role"));
            paragraph(card, "Email", text(contact, "email"));
            paragraph(card, "Phone", text(contact, "phone"));
        }
        if (!found) parent.addView(ui.text("No contacts saved.", 14, AppUi.MUTED, false));

        heading(parent, "Outreach history");
        List<JSONObject> logs = new ArrayList<>();
        for (JSONObject log : rows(app.workspace, "outreachLogs")) {
            if (id.equals(text(log, "company_id"))) logs.add(log);
        }
        logs.sort(Comparator.comparing((JSONObject log) -> text(log, "sent_at")).reversed());
        for (JSONObject log : logs) {
            LinearLayout card = ui.card(parent);
            String subject = text(log, "subject");
            card.addView(ui.text(subject.isEmpty() ? text(log, "channel") : subject, 17, AppUi.INK, true));
            String date = text(log, "sent_at");
            if (date.length() >= 10) paragraph(card, "Sent", day(date.substring(0, 10)));
            paragraph(card, "Outcome", text(log, "outcome"));
        }
        if (logs.isEmpty()) parent.addView(ui.text("No outreach logged.", 14, AppUi.MUTED, false));
    }

    void pipeline() {
        LinearLayout parent = app.content;
        EditText search = searchField(parent, "Search opportunities");
        LinearLayout filters = ui.row();
        parent.addView(filters);
        LinearLayout list = ui.column();
        ui.gap(parent, 10);
        parent.addView(list);

        Consumer<String> populate = query -> {
            List<JSONObject> filtered = new ArrayList<>();
            for (JSONObject item : rows(app.workspace, "opportunities")) {
                if (!stage.isEmpty() && !stage.equals(text(item, "stage"))) continue;
                if (!owner.isEmpty() && !owner.equals(text(item, "owner_id"))) continue;
                if (matches(query, text(item, "title"), companyName(item))) filtered.add(item);
            }
            showPage(list, filtered, 35, item -> opportunityCard(list, item), "No matching opportunities.");
        };
        TextView stageButton = ui.button(stage.isEmpty() ? "Any stage" : label(stage), false, () -> {
            String[] options = new String[LABELS.length + 1];
            options[0] = "Any stage";
            System.arraycopy(LABELS, 0, options, 1, LABELS.length);
            new AlertDialog.Builder(app).setTitle("Filter by stage").setItems(options, (dialog, index) -> {
                stage = index == 0 ? "" : STAGES[index - 1];
                ((TextView) filters.getChildAt(0)).setText(options[index]);
                populate.accept(value(search));
            }).show();
        });
        ui.addWeighted(filters, stageButton);
        ui.addWeighted(filters, ui.button(owner.isEmpty() ? "Any owner" : ownerName(owner), false, () -> {
            List<JSONObject> team = rows(app.workspace, "team");
            String[] names = new String[team.size() + 1];
            names[0] = "Any owner";
            for (int index = 0; index < team.size(); index++) names[index + 1] = text(team.get(index), "full_name");
            new AlertDialog.Builder(app).setTitle("Filter by owner").setItems(names, (dialog, index) -> {
                owner = index == 0 ? "" : text(team.get(index - 1), "id");
                ((TextView) filters.getChildAt(1)).setText(names[index]);
                populate.accept(value(search));
            }).show();
        }));
        filterInput(search, populate);
    }

    private void opportunityCard(LinearLayout parent, JSONObject item) {
        LinearLayout card = ui.card(parent);
        card.addView(ui.text(label(text(item, "stage")), 13, AppUi.BLUE, true));
        card.addView(ui.text(text(item, "title"), 17, AppUi.INK, true));
        paragraph(card, "", companyName(item));
        paragraph(card, "", text(item, "next_action"));
        String due = day(text(item, "next_action_date"));
        if (!due.isEmpty()) paragraph(card, "Due", due);
        LinearLayout actions = ui.row();
        JSONObject company = app.find("companies", text(item, "company_id"));
        if (company != null) ui.addWeighted(actions, ui.button("Company", false, () -> company(company, app::backToTab)));
        String member = text(item, "owner_id");
        JSONObject viewer = app.workspace.optJSONObject("currentUser");
        if (!"member".equals(text(viewer, "role")) || member.isEmpty() || member.equals(text(viewer, "id"))) {
            ui.addWeighted(actions, ui.button("Edit follow-up", false, () -> edit(item)));
        }
        if (actions.getChildCount() > 0) {
            ui.gap(card, 8);
            card.addView(actions);
        }
    }

    private void edit(JSONObject item) {
        app.begin("Edit follow-up", app::backToTab, false);
        LinearLayout card = ui.card(app.content);
        card.addView(ui.text(text(item, "title"), 20, AppUi.INK, true));
        heading(card, "Stage");
        Spinner stageField = new Spinner(app);
        ArrayAdapter<String> options = new ArrayAdapter<>(app, android.R.layout.simple_spinner_item, LABELS);
        options.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        stageField.setAdapter(options);
        stageField.setMinimumHeight(ui.dp(48));
        stageField.setContentDescription("Stage");
        int position = java.util.Arrays.asList(STAGES).indexOf(text(item, "stage"));
        stageField.setSelection(Math.max(0, position));
        card.addView(stageField);
        heading(card, "Next action");
        EditText action = ui.field("Next action", text(item, "next_action"), InputType.TYPE_CLASS_TEXT);
        card.addView(action);
        heading(card, "Due date");
        String[] due = {text(item, "next_action_date")};
        TextView dateButton = ui.button(due[0].isEmpty() ? "Choose date" : day(due[0]), false, () -> {});
        dateButton.setOnClickListener(view -> {
            LocalDate date = due[0].isEmpty() ? LocalDate.now() : LocalDate.parse(due[0]);
            new DatePickerDialog(app, (picker, year, month, dayOfMonth) -> {
                due[0] = LocalDate.of(year, month + 1, dayOfMonth).toString();
                dateButton.setText(day(due[0]));
            }, date.getYear(), date.getMonthValue() - 1, date.getDayOfMonth()).show();
        });
        card.addView(dateButton);
        ui.gap(card, 12);
        TextView error = ui.text("", 14, AppUi.RED, false);
        card.addView(error);
        String id = Uri.encode(text(item, "id"));
        TextView save = ui.button("Save changes", true, () -> {});
        save.setOnClickListener(view -> {
            String selected = STAGES[stageField.getSelectedItemPosition()];
            if (active(selected) && (value(action).isEmpty() || due[0].isEmpty())) {
                error.setText("Enter a next action and due date.");
                return;
            }
            app.hideKeyboard();
            save.setEnabled(false);
            save.setText("Saving…");
            JSONObject patch = json("stage", selected, "next_action", value(action),
                    "next_action_date", due[0].isEmpty() ? null : due[0]);
            app.request(() -> app.api.request("PATCH", "/api/opportunities/" + id, patch), result -> {
                app.replace("opportunities", result.optJSONObject("opportunity"));
                if (save.isAttachedToWindow()) app.backToTab();
                app.notice("Follow-up saved.");
            }, message -> {
                save.setEnabled(true);
                save.setText("Save changes");
                error.setText(message);
            });
        });
        card.addView(save);
    }

    EditText searchField(LinearLayout parent, String hint) {
        EditText search = ui.field(hint, "", InputType.TYPE_CLASS_TEXT);
        search.setSingleLine(true);
        parent.addView(search);
        ui.gap(parent, 10);
        return search;
    }

    static void filterInput(EditText field, Consumer<String> listener) {
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) {
                listener.accept(text.toString().trim());
            }
            @Override public void afterTextChanged(Editable text) {}
        });
        listener.accept(value(field));
    }

    void heading(LinearLayout parent, String title) {
        ui.gap(parent, 8);
        TextView heading = ui.text(title, 16, AppUi.INK, true);
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        parent.addView(heading);
        ui.gap(parent, 5);
    }

    void paragraph(LinearLayout parent, String label, String value) {
        if (value.isEmpty()) return;
        ui.gap(parent, 3);
        parent.addView(ui.text(label.isEmpty() ? value : label + " · " + value, 14, AppUi.MUTED, false));
    }

    void showPage(LinearLayout list, List<JSONObject> data, int size, Consumer<JSONObject> render, String empty) {
        list.removeAllViews();
        if (data.isEmpty()) {
            list.addView(ui.text(empty, 15, AppUi.MUTED, false));
            return;
        }
        for (int index = 0; index < Math.min(size, data.size()); index++) render.accept(data.get(index));
        if (data.size() > size) {
            list.addView(ui.button("Show more", false, () -> showPage(list, data, size + 35, render, empty)));
        }
    }

    static boolean matches(String query, String... parts) {
        String haystack = String.join(" ", parts).toLowerCase(Locale.ROOT);
        return haystack.contains(query.toLowerCase(Locale.ROOT));
    }

    private String companyName(JSONObject item) {
        return text(app.find("companies", text(item, "company_id")), "name");
    }

    private String ownerName(String id) {
        return text(app.find("team", id), "full_name");
    }

    static String day(String date) {
        if (date.isEmpty()) return "";
        try {
            return LocalDate.parse(date).format(DAY);
        } catch (DateTimeParseException ignored) {
            return date;
        }
    }

    private static String label(String stage) {
        int index = java.util.Arrays.asList(STAGES).indexOf(stage);
        return index < 0 ? stage : LABELS[index];
    }

    private static boolean active(String stage) {
        return !stage.equals("won") && !stage.equals("lost");
    }
}
