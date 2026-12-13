package com.acesintelligence.leads;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.RemoteException;
import android.support.customtabs.ICustomTabsCallback;
import android.support.customtabs.ICustomTabsService;

public final class LauncherActivity extends Activity {
    private static final Uri START_URL = Uri.parse("https://leads.acesintelligence.xyz/");
    private static final String TABS_SERVICE = "android.support.customtabs.action.CustomTabsService";
    private static final String SESSION_EXTRA = "android.support.customtabs.extra.SESSION";
    private static final String TRUSTED_EXTRA =
            "android.support.customtabs.extra.LAUNCH_AS_TRUSTED_WEB_ACTIVITY";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable openBrowser = () -> launch(null, null);
    private boolean bound;
    private boolean launched;

    private final ICustomTabsCallback.Stub callback = new ICustomTabsCallback.Stub() {
        @Override public void onNavigationEvent(int event, Bundle extras) {}
        @Override public void extraCallback(String name, Bundle extras) {}
        @Override public Bundle extraCallbackWithResult(String name, Bundle extras) { return null; }
        @Override public void onMessageChannelReady(Bundle extras) {}
        @Override public void onPostMessage(String message, Bundle extras) {}
        @Override public void onRelationshipValidationResult(
                int relation, Uri origin, boolean result, Bundle extras) {}
        @Override public void onActivityResized(int height, int width, Bundle extras) {}
        @Override public void onWarmupCompleted(Bundle extras) {}
        @Override public void onActivityLayout(
                int left, int top, int right, int bottom, int state, Bundle extras) {}
        @Override public void onMinimized(Bundle extras) {}
        @Override public void onUnminimized(Bundle extras) {}
    };

    private final ServiceConnection connection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName component, IBinder binder) {
            ICustomTabsService service = ICustomTabsService.Stub.asInterface(binder);
            try {
                if (service != null && service.newSession(callback)) {
                    launch(component.getPackageName(), callback.asBinder());
                    return;
                }
            } catch (RemoteException ignored) {
                // The selected browser stopped before creating a tab.
            }
            openBrowser.run();
        }

        @Override public void onServiceDisconnected(ComponentName component) {
            openBrowser.run();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        PackageManager packages = getPackageManager();
        ResolveInfo defaultBrowser = packages.resolveActivity(
                new Intent(Intent.ACTION_VIEW, START_URL), PackageManager.MATCH_DEFAULT_ONLY);
        Intent service = new Intent(TABS_SERVICE);
        if (defaultBrowser != null) {
            service.setPackage(defaultBrowser.activityInfo.packageName);
        }
        if (defaultBrowser == null || packages.resolveService(service, 0) == null) {
            service.setPackage("com.android.chrome");
        }
        try {
            bound = bindService(service, connection, BIND_AUTO_CREATE);
        } catch (SecurityException ignored) {
            bound = false;
        }
        if (bound) {
            handler.postDelayed(openBrowser, 1800);
        } else {
            openBrowser.run();
        }
    }

    private void launch(String browserPackage, IBinder session) {
        if (launched || isFinishing()) return;
        launched = true;
        handler.removeCallbacks(openBrowser);
        if (session != null) {
            Intent trustedTab = new Intent(Intent.ACTION_VIEW, START_URL).setPackage(browserPackage);
            Bundle extras = new Bundle();
            extras.putBinder(SESSION_EXTRA, session);
            trustedTab.putExtras(extras);
            trustedTab.putExtra(TRUSTED_EXTRA, true);
            if (tryOpen(trustedTab)) return;
        }

        if (tryOpen(new Intent(Intent.ACTION_VIEW, START_URL))) return;
        new AlertDialog.Builder(this)
                .setTitle("ACES Leads")
                .setMessage("Install an Android browser to open your workspace.")
                .setPositiveButton(android.R.string.ok, (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    private boolean tryOpen(Intent intent) {
        try {
            startActivity(intent);
            finish();
            return true;
        } catch (ActivityNotFoundException | SecurityException ignored) {
            return false;
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(openBrowser);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
