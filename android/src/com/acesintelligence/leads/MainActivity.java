package com.acesintelligence.leads;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String[] TABS = {"My Work", "Leads", "Pipeline", "Inbox"};
    final ExecutorService network = Executors.newSingleThreadExecutor();
    ApiClient api;
    AppUi ui;
    JSONObject workspace;
    LinearLayout content;
    private LinearLayout root;
    private Runnable back;
    private int tab;
    private boolean busy;
    private WorkspaceScreens leads;
    private InboxScreens inbox;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ui = new AppUi(this);
        api = new ApiClient(this);
        leads = new WorkspaceScreens(this);
        inbox = new InboxScreens(this);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        if (api.hasSession()) {
            begin("ACES Leads", null, false);
            loadWorkspace();
        } else {
            login("");
        }
    }

    @Override
    public void onBackPressed() {
        goBack();
    }

    private void goBack() {
        if (back != null) {
            back.run();
        } else if (workspace != null && tab != 0) {
            select(0);
        } else {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        network.shutdown();
        super.onDestroy();
    }

    void begin(String title, Runnable backAction, boolean tabs) {
        back = backAction;
        root = ui.column();
        root.setBackgroundColor(AppUi.PAGE);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().setStatusBarColor(AppUi.PAGE);
            getWindow().setNavigationBarColor(AppUi.WHITE);
        }
        setContentView(root);

        LinearLayout header = ui.row();
        header.setPadding(ui.dp(16), ui.dp(8), ui.dp(16), ui.dp(5));
        if (backAction != null) {
            TextView backButton = ui.button("‹", false, backAction);
            backButton.setContentDescription("Back");
            header.addView(backButton, new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48)));
        } else {
            ImageView logo = new ImageView(this);
            logo.setImageResource(R.drawable.aces_leads);
            header.addView(logo, new LinearLayout.LayoutParams(ui.dp(36), ui.dp(36)));
        }
        TextView heading = ui.text(title, 23, AppUi.INK, true);
        if (Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, -2, 1);
        titleParams.setMargins(ui.dp(10), 0, ui.dp(6), 0);
        header.addView(heading, titleParams);
        if (tabs) {
            TextView more = ui.button("⋯", false, () -> {});
            more.setContentDescription("Workspace actions");
            more.setOnClickListener(view -> showMenu(more));
            header.addView(more, new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48)));
        }
        root.addView(header);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        content = ui.column();
        content.setPadding(ui.dp(16), ui.dp(10), ui.dp(16), ui.dp(16));
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        if (tabs) {
            LinearLayout nav = ui.row();
            nav.setBackgroundColor(AppUi.WHITE);
            nav.setPadding(ui.dp(9), ui.dp(7), ui.dp(9), ui.dp(7));
            for (int i = 0; i < TABS.length; i++) {
                int index = i;
                TextView item = ui.button(TABS[i], tab == i, () -> select(index));
                item.setSelected(tab == i);
                ui.addWeighted(nav, item);
            }
            root.addView(nav);
        }
    }

    private void login(String message) {
        begin("ACES Leads", null, false);
        ui.gap(content, 24);
        content.addView(ui.text("Sign in to your workspace", 29, AppUi.INK, true));
        ui.gap(content, 18);
        LinearLayout form = ui.card(content);
        EditText email = ui.field("Work email", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        email.setAutofillHints(View.AUTOFILL_HINT_EMAIL_ADDRESS);
        EditText password = ui.field("ACES Leads password", "", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        form.addView(email);
        ui.gap(form, 10);
        form.addView(password);
        ui.gap(form, 12);
        TextView error = ui.text(message, 14, AppUi.RED, false);
        error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        form.addView(error);
        final boolean[] submitting = {false};
        TextView action = ui.button("Sign in", true, () -> {
            if (submitting[0]) return;
            String account = value(email);
            String secret = password.getText().toString();
            if (account.isEmpty() || secret.isEmpty()) {
                error.setText("Enter your work email and password.");
                return;
            }
            submitting[0] = true;
            error.setText("Signing in…");
            network.execute(() -> {
                try {
                    api.signIn(account, secret);
                    runOnUiThread(() -> {
                        if (isDestroyed()) return;
                        hideKeyboard();
                        begin("ACES Leads", null, false);
                        loadWorkspace();
                    });
                } catch (Exception failure) {
                    runOnUiThread(() -> {
                        submitting[0] = false;
                        error.setText(errorMessage(failure));
                    });
                }
            });
        });
        form.addView(action);
    }

    private void showMenu(View anchor) {
        PopupMenu menu = new PopupMenu(this, anchor);
        menu.getMenu().add("Refresh workspace").setOnMenuItemClickListener(item -> {
            if (tab == 3) inbox.load(true);
            else loadWorkspace();
            return true;
        });
        menu.getMenu().add("Sign out").setOnMenuItemClickListener(item -> {
            new AlertDialog.Builder(this).setMessage("Sign out of ACES Leads?")
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Sign out", (dialog, which) -> {
                        workspace = null;
                        tab = 0;
                        inbox.clear();
                        leads.clear();
                        busy = true;
                        network.execute(() -> {
                            api.signOut();
                            runOnUiThread(() -> {
                                busy = false;
                                if (!isDestroyed()) login("");
                            });
                        });
                    }).show();
            return true;
        });
        menu.show();
    }

    private void loadWorkspace() {
        if (busy) return;
        if (workspace == null) loading(content, "Loading your workspace…", null);
        request(() -> api.get("/api/workspace"), data -> {
            workspace = data;
            select(tab);
        }, message -> {
            if (workspace != null) {
                notice(message);
            } else {
                loading(content, message, this::loadWorkspace);
                content.addView(ui.button("Sign out", false, () -> {
                    api.signOut();
                    login("");
                }));
            }
        });
    }

    void select(int choice) {
        hideKeyboard();
        tab = choice;
        begin(TABS[tab], null, true);
        switch (tab) {
            case 0: leads.myWork(); break;
            case 1: leads.companies(); break;
            case 2: leads.pipeline(); break;
            case 3: inbox.load(false); break;
            default: throw new IllegalArgumentException("Unknown workspace screen");
        }
    }

    boolean isInbox() {
        return tab == 3 && back == null && workspace != null;
    }

    void setBackAction(Runnable action) {
        back = action;
    }

    void backToTab() {
        select(tab);
    }

    void hideKeyboard() {
        View view = getCurrentFocus();
        if (view != null) getSystemService(InputMethodManager.class)
                .hideSoftInputFromWindow(view.getWindowToken(), 0);
    }

    void loading(LinearLayout parent, String message, Runnable retry) {
        parent.removeAllViews();
        parent.addView(ui.text(message, 15, AppUi.MUTED, false));
        if (retry != null) {
            ui.gap(parent, 8);
            parent.addView(ui.button("Retry", false, retry));
        }
    }

    interface Request {
        JSONObject run() throws Exception;
    }

    interface Success {
        void accept(JSONObject data);
    }

    interface Failure {
        void accept(String message);
    }

    void request(Request action, Success success, Failure failure) {
        if (busy) {
            failure.accept("Another update is still in progress.");
            return;
        }
        busy = true;
        network.execute(() -> {
            try {
                JSONObject result = action.run();
                runOnUiThread(() -> {
                    busy = false;
                    if (!isDestroyed()) success.accept(result);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    busy = false;
                    if (isDestroyed()) return;
                    if (error instanceof ApiClient.ApiException && ((ApiClient.ApiException) error).status == 401) {
                        workspace = null;
                        tab = 0;
                        inbox.clear();
                        leads.clear();
                        login("Your session expired. Sign in again.");
                    } else {
                        failure.accept(errorMessage(error));
                    }
                });
            }
        });
    }

    void notice(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    static JSONObject json(Object... pairs) {
        JSONObject payload = new JSONObject();
        try {
            for (int i = 0; i < pairs.length; i += 2) {
                payload.put((String) pairs[i], pairs[i + 1] == null ? JSONObject.NULL : pairs[i + 1]);
            }
        } catch (JSONException error) {
            throw new IllegalArgumentException(error);
        }
        return payload;
    }

    static String text(JSONObject item, String field) {
        return item == null || item.isNull(field) ? "" : item.optString(field, "");
    }

    static String value(EditText field) {
        return field.getText().toString().trim();
    }

    static List<JSONObject> rows(JSONObject object, String field) {
        List<JSONObject> rows = new ArrayList<>();
        JSONArray array = object == null ? null : object.optJSONArray(field);
        if (array == null) return rows;
        for (int i = 0; i < array.length(); i++) {
            if (array.optJSONObject(i) != null) rows.add(array.optJSONObject(i));
        }
        return rows;
    }

    JSONObject find(String table, String id) {
        for (JSONObject row : rows(workspace, table)) {
            if (text(row, "id").equals(id)) return row;
        }
        return null;
    }

    void replace(String field, JSONObject item) {
        JSONArray array = workspace.optJSONArray(field);
        if (item == null || array == null) return;
        for (int index = 0; index < array.length(); index++) {
            if (text(array.optJSONObject(index), "id").equals(text(item, "id"))) {
                try {
                    array.put(index, item);
                } catch (JSONException error) {
                    throw new IllegalArgumentException(error);
                }
                return;
            }
        }
        array.put(item);
    }

    private static String errorMessage(Exception failure) {
        if (failure instanceof ApiClient.ApiException) return failure.getMessage();
        if (failure instanceof IOException) return "Could not reach ACES Leads. Check your connection and try again.";
        return "The workspace request could not be completed.";
    }
}
