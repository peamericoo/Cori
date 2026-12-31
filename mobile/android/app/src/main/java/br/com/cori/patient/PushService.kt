package br.com.cori.patient

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.flow.MutableStateFlow

// Accept data messages only. The transport must never send notification payloads.
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { updates.value++ }

    override fun onMessageReceived(message: RemoteMessage) {
        if (!getSharedPreferences("settings", Context.MODE_PRIVATE).getBoolean("push", false)) return
        updates.value++
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = "updates"
        manager.createNotificationChannel(NotificationChannel(channel, "Avisos", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        manager.notify(1, Notification.Builder(this, channel)
            .setSmallIcon(R.drawable.cori0)
            .setContentTitle("Cori").setContentText("Você tem uma atualização no Cori")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true).setContentIntent(open).build())
    }

    companion object { val updates = MutableStateFlow(0) }
}
