package app.hidenotifications;

import android.app.NotificationManager;
import android.app.NotificationManager.Policy;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.service.notification.NotificationListenerService;

/**
 * Turns hiding on and off.
 *
 * Do Not Disturb is switched on with every visual effect suppressed, so Android itself removes
 * notifications from the status bar, the panel and the lock screen, and shows them again when it
 * is switched off. The strong APK also snoozes them through {@link HideListener}.
 */
final class Hider {
    private static final int HIDE_EVERYTHING =
            Policy.SUPPRESSED_EFFECT_PEEK
                    | Policy.SUPPRESSED_EFFECT_STATUS_BAR
                    | Policy.SUPPRESSED_EFFECT_NOTIFICATION_LIST
                    | Policy.SUPPRESSED_EFFECT_BADGE
                    | Policy.SUPPRESSED_EFFECT_AMBIENT
                    | Policy.SUPPRESSED_EFFECT_LIGHTS
                    | Policy.SUPPRESSED_EFFECT_FULL_SCREEN_INTENT;

    private Hider() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("state", Context.MODE_PRIVATE);
    }

    private static NotificationManager nm(Context c) {
        return c.getSystemService(NotificationManager.class);
    }

    private static ComponentName listener(Context c) {
        return new ComponentName(c, HideListener.class);
    }

    /** True in the strong APK, whose manifest declares the listener. */
    static boolean isStrong(Context c) {
        try {
            c.getPackageManager().getServiceInfo(listener(c), 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    static boolean hasDndAccess(Context c) {
        return nm(c).isNotificationPolicyAccessGranted();
    }

    static boolean hasListenerAccess(Context c) {
        return nm(c).isNotificationListenerAccessGranted(listener(c));
    }

    static boolean isReady(Context c) {
        return hasDndAccess(c) && (!isStrong(c) || hasListenerAccess(c));
    }

    static boolean isOn(Context c) {
        return prefs(c).getBoolean("on", false);
    }

    /** Do Not Disturb can also be switched off elsewhere; treat that as switching us off. */
    static void sync(Context c) {
        if (isOn(c) && hasDndAccess(c)
                && nm(c).getCurrentInterruptionFilter()
                        == NotificationManager.INTERRUPTION_FILTER_ALL) {
            turnOff(c);
        }
    }

    static void turnOn(Context c) {
        if (isOn(c)) return;
        NotificationManager nm = nm(c);
        Policy old = nm.getNotificationPolicy();
        int oldFilter = nm.getCurrentInterruptionFilter();

        // Calls, alarms and media sound keep working; everything else is hidden.
        nm.setNotificationPolicy(new Policy(
                Policy.PRIORITY_CATEGORY_CALLS
                        | Policy.PRIORITY_CATEGORY_ALARMS
                        | Policy.PRIORITY_CATEGORY_MEDIA,
                Policy.PRIORITY_SENDERS_ANY,
                Policy.PRIORITY_SENDERS_ANY,
                HIDE_EVERYTHING,
                Policy.CONVERSATION_SENDERS_NONE));
        nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);

        prefs(c).edit()
                .putInt("filter", oldFilter)
                .putInt("categories", old.priorityCategories)
                .putInt("callSenders", old.priorityCallSenders)
                .putInt("messageSenders", old.priorityMessageSenders)
                .putInt("effects", old.suppressedVisualEffects)
                .putInt("conversationSenders", old.priorityConversationSenders)
                .putBoolean("on", true)
                .commit();
        updateListener(c);
    }

    static void turnOff(Context c) {
        if (!isOn(c)) return;
        SharedPreferences p = prefs(c);
        p.edit().putBoolean("on", false).commit();
        updateListener(c);

        if (!hasDndAccess(c)) return;
        NotificationManager nm = nm(c);
        if (nm.getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL) {
            int filter = p.getInt("filter", NotificationManager.INTERRUPTION_FILTER_ALL);
            nm.setInterruptionFilter(filter == NotificationManager.INTERRUPTION_FILTER_UNKNOWN
                    ? NotificationManager.INTERRUPTION_FILTER_ALL : filter);
        }
        nm.setNotificationPolicy(new Policy(
                p.getInt("categories", 0),
                p.getInt("callSenders", 0),
                p.getInt("messageSenders", 0),
                p.getInt("effects", 0),
                p.getInt("conversationSenders", Policy.CONVERSATION_SENDERS_NONE)));
    }

    private static void updateListener(Context c) {
        if (!isStrong(c)) return;
        if (HideListener.instance != null) {
            HideListener.instance.apply();
        } else {
            // onListenerConnected() applies the state once Android binds us again.
            NotificationListenerService.requestRebind(listener(c));
        }
    }
}
