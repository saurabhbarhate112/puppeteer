package app.hidenotifications;

import android.app.Notification;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.HashSet;
import java.util.Set;

/**
 * Strong APK only: snoozes notifications, which removes them from the phone's panel, and brings
 * them back afterwards. It never reads their title or text.
 */
public class HideListener extends NotificationListenerService {
    /** If hiding is never switched off, Android brings them back after this long. */
    private static final long HIDE_MS = 12 * 60 * 60 * 1000L;
    /** Snoozing an already snoozed notification again just resets its timer. */
    private static final long RESTORE_MS = 300;

    static volatile HideListener instance;

    @Override
    public void onListenerConnected() {
        instance = this;
        Hider.sync(this);
        apply();
    }

    @Override
    public void onListenerDisconnected() {
        instance = null;
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    @Override
    public void onInterruptionFilterChanged(int filter) {
        Hider.sync(this);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (Hider.isOn(this)) hide(sbn);
    }

    void apply() {
        boolean hiding = Hider.prefs(this).getBoolean("hiding", false);
        if (Hider.isOn(this)) {
            if (!hiding) {
                // Remember what the user had snoozed, so it isn't brought back early.
                Set<String> userSnoozed = new HashSet<>();
                for (StatusBarNotification sbn : getSnoozedNotifications()) {
                    userSnoozed.add(sbn.getKey());
                }
                Hider.prefs(this).edit()
                        .putStringSet("userSnoozed", userSnoozed)
                        .putBoolean("hiding", true)
                        .commit();
            }
            for (StatusBarNotification sbn : getActiveNotifications()) hide(sbn);
        } else if (hiding) {
            Set<String> userSnoozed =
                    Hider.prefs(this).getStringSet("userSnoozed", new HashSet<>());
            for (StatusBarNotification sbn : getSnoozedNotifications()) {
                if (!userSnoozed.contains(sbn.getKey())) {
                    snoozeNotification(sbn.getKey(), RESTORE_MS);
                }
            }
            Hider.prefs(this).edit().putBoolean("hiding", false).commit();
        }
    }

    private void hide(StatusBarNotification sbn) {
        Notification n = sbn.getNotification();
        // Keep calls, alarms and music controls usable.
        if (Notification.CATEGORY_CALL.equals(n.category)
                || Notification.CATEGORY_ALARM.equals(n.category)
                || n.extras.containsKey(Notification.EXTRA_MEDIA_SESSION)) {
            return;
        }
        snoozeNotification(sbn.getKey(), HIDE_MS);
    }
}
