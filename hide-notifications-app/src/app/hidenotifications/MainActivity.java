package app.hidenotifications;

import android.app.Activity;
import android.app.StatusBarManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** One-time setup screen, with a switch that does the same as the panel button. */
public class MainActivity extends Activity {
    private LinearLayout box;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        Hider.sync(this);
        draw();
    }

    private void draw() {
        box.removeAllViews();
        // Checked first: it grants Do Not Disturb access as well.
        if (Hider.isStrong(this) && !Hider.hasListenerAccess(this)) {
            text("Allow notification access for this app.\n\nIf it is greyed out: open App info, "
                    + "tap ⋮ (top right), then \"Allow restricted settings\", and try again.");
            button("Allow notification access",
                    () -> open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
            button("App info", () -> open(new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null))));
            return;
        }
        if (!Hider.hasDndAccess(this)) {
            text("Allow Do Not Disturb access for this app.");
            button("Allow access",
                    () -> open(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)));
            return;
        }
        boolean on = Hider.isOn(this);
        text(on ? "Notifications are hidden." : "Notifications are showing.");
        button(on ? "Show notifications" : "Hide notifications", () -> {
            if (on) {
                Hider.turnOff(this);
            } else {
                Hider.turnOn(this);
            }
            draw();
        });
        if (Build.VERSION.SDK_INT >= 33) {
            button("Add button to notification panel", this::addTile);
        } else {
            text("Edit your notification panel and drag in \"Hide Notifications\".");
        }
    }

    private void addTile() {
        getSystemService(StatusBarManager.class).requestAddTileService(
                new ComponentName(this, HideTile.class),
                getString(R.string.app_name),
                Icon.createWithResource(this, R.drawable.ic_tile),
                getMainExecutor(),
                result -> {});
    }

    private void open(Intent intent) {
        startActivity(intent);
    }

    private void text(String s) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextSize(18);
        v.setPadding(0, 0, 0, box.getPaddingTop());
        box.addView(v);
    }

    private void button(String label, Runnable action) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(v -> action.run());
        box.addView(b, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }
}
