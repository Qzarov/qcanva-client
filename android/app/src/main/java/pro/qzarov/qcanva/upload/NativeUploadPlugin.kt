package pro.qzarov.qcanva.upload

import android.content.pm.ApplicationInfo
import android.security.NetworkSecurityPolicy
import android.util.Log
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.net.URL

/**
 * The page's side of [UploadQueue]: `enqueue` a picked file (named by its
 * name and size, see [PickedFiles]) with the request to send; progress and
 * the outcome come back as `uploadProgress` / `uploadFinished`; `status`
 * answers a page that was asleep; `cancel` stops one.
 */
@CapacitorPlugin(name = "NativeUpload")
class NativeUploadPlugin : Plugin() {
    companion object {
        private const val TAG = "NativeUploadPlugin"
    }

    private val forward: (String, JSONObject) -> Unit = { event, data ->
        try {
            notifyListeners(event, JSObject.fromJSONObject(data), true)
        } catch (e: Exception) {
            Log.w(TAG, "cannot forward $event", e)
        }
    }

    override fun load() {
        UploadQueue.addListener(forward)
    }

    override fun handleOnDestroy() {
        UploadQueue.removeListener(forward)
    }

    private fun isDebuggableBuild(): Boolean =
        (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    private fun isAllowedUploadUrl(raw: String): Boolean {
        if (raw.contains('\r') || raw.contains('\n')) return false
        val parsed = try { URL(raw) } catch (_: Exception) { return false }
        val host = parsed.host
        if (host.isNullOrBlank()) return false
        if (parsed.protocol.equals("https", ignoreCase = true)) return true
        // Local stand/dev debug builds allow plain http via src/debug/AndroidManifest.xml.
        if (parsed.protocol.equals("http", ignoreCase = true) && isDebuggableBuild()) {
            return NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted(host)
        }
        return false
    }

    private fun sanitizeHeaderToken(value: String): String =
        value.replace("\r", "").replace("\n", "").replace("\"", "")

    /** The file was not picked through the chooser (or long ago): `accepted: false`, the page uploads it itself. */
    @PluginMethod
    fun enqueue(call: PluginCall) {
        val id = call.getString("id")
        val name = call.getString("name")
        val url = call.getString("url")
        val method = (call.getString("method") ?: "POST").uppercase()
        if (
            id.isNullOrEmpty() ||
            name.isNullOrEmpty() ||
            url.isNullOrEmpty() ||
            !isAllowedUploadUrl(url) ||
            (method != "POST" && method != "PUT")
        ) {
            call.resolve(JSObject().put("accepted", false))
            return
        }
        val size = call.getLong("size") ?: -1L
        val uri = PickedFiles.take(name, size)
        if (uri == null) {
            call.resolve(JSObject().put("accepted", false))
            return
        }
        val headers = mutableMapOf<String, String>()
        call.getObject("headers")?.let { obj ->
            for (key in obj.keys()) {
                val safeKey = sanitizeHeaderToken(key)
                if (safeKey.isEmpty()) continue
                obj.getString(key)?.let { headers[safeKey] = it.replace("\r", "").replace("\n", "") }
            }
        }
        val rawField = sanitizeHeaderToken(call.getString("field") ?: "file").ifEmpty { "file" }
        val rawContentType = sanitizeHeaderToken(call.getString("contentType") ?: "application/octet-stream")
            .ifEmpty { "application/octet-stream" }
        val job = UploadQueue.Job(
            id = id,
            uri = uri,
            name = name,
            size = size,
            url = url,
            method = method,
            headers = headers,
            mode = if (call.getString("mode") == "raw") UploadQueue.Mode.RAW else UploadQueue.Mode.MULTIPART,
            field = rawField,
            contentType = rawContentType,
        )
        UploadQueue.enqueue(context, job)
        call.resolve(JSObject().put("accepted", true))
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        call.getString("id")?.let { UploadQueue.cancel(it) }
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val list = JSArray()
        for (job in UploadQueue.snapshot()) list.put(job)
        call.resolve(JSObject().put("uploads", list))
    }

    /** The page took a finished upload's outcome: no need to keep it. */
    @PluginMethod
    fun forget(call: PluginCall) {
        call.getString("id")?.let { UploadQueue.forget(it) }
        call.resolve()
    }
}
