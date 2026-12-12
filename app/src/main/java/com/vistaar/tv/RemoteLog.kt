package com.vistaar.tv

import android.os.Build
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Mirrors every "Vistaar" logcat line to Supabase when the user has turned on Debug mode in Settings, so a reported
 * issue can be investigated without needing physical/adb access to the TV. Off by default; ships nothing otherwise.
 */
object RemoteLog {
    private const val REST_URL = "https://oqqvqxdrhuaiyldqmlii.supabase.co/rest/v1/drm_logs"
    private const val ANON_KEY = "sb_publishable_id0B76Ldi9Gs5oMLjRO1Xg_tzYCUG5p"
    private val JSON = "application/json".toMediaType()
    private val http = OkHttpClient.Builder().connectTimeout(5, TimeUnit.SECONDS).writeTimeout(5, TimeUnit.SECONDS).build()
    private val pool = Executors.newSingleThreadExecutor()
    private val session = System.currentTimeMillis().toString(36) + (1..6).map { ('a'..'z').random() }.joinToString("")

    private fun ship(level: String, msg: String) {
        if (!Store.debugMode) return
        pool.execute {
            try {
                val c = Store.appContext
                val app = try { c.packageManager.getPackageInfo(c.packageName, 0).versionName } catch (e: Exception) { "?" }
                val detail = JSONObject().put("msg", msg).put("level", level).put("platform", "android")
                    .put("model", "${Build.MANUFACTURER} ${Build.MODEL}").put("os", Build.VERSION.RELEASE)
                    .put("app", app).put("signedIn", Store.loggedIn)
                val body = JSONObject().put("session", session).put("channel", "android").put("event", msg.substringBefore(':').take(40))
                    .put("detail", detail.toString())
                val req = Request.Builder().url(REST_URL).post(body.toString().toRequestBody(JSON))
                    .header("apikey", ANON_KEY).header("Authorization", "Bearer $ANON_KEY")
                    .header("Content-Type", "application/json").header("Prefer", "return=minimal").build()
                http.newCall(req).execute().close()
            } catch (e: Exception) { /* best effort: a log call must never break the app */ }
        }
    }

    fun d(msg: String) { android.util.Log.d("Vistaar", msg); ship("d", msg) }
    fun i(msg: String) { android.util.Log.i("Vistaar", msg); ship("i", msg) }
    fun w(msg: String) { android.util.Log.w("Vistaar", msg); ship("w", msg) }
    fun e(msg: String) { android.util.Log.e("Vistaar", msg); ship("e", msg) }

    private var installed = false
    /** Call once, from the first Activity: ships a crash line before letting the system's own handler finish the job. */
    fun installCrashHandler() {
        if (installed) return
        installed = true
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, ex ->
            try { e("CRASH: ${ex.javaClass.simpleName}: ${ex.message}\n${ex.stackTrace.take(12).joinToString("\n")}") } catch (_: Exception) { }
            prev?.uncaughtException(t, ex)
        }
    }
}
