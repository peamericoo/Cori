package br.com.cori.patient

import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocketListener
import org.json.JSONObject

class ApiError(val status: Int) : Exception()

class Api {
    private val http = OkHttpClient.Builder()
        .callTimeout(15, TimeUnit.SECONDS).pingInterval(30, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()

    private fun request(path: String, bearer: String?) = Request.Builder().apply {
        check(BuildConfig.ORIGIN.isNotBlank())
        url(BuildConfig.ORIGIN + path)
        header("Cache-Control", "no-store")
        if (bearer != null) header("Authorization", "Bearer $bearer")
    }

    suspend fun call(
        path: String, bearer: String? = null, body: JSONObject? = null,
        method: String = if (body != null) "POST" else "GET", key: UUID? = null,
    ): String = withContext(Dispatchers.IO) {
        val request = request(path, bearer).apply {
            if (key != null) header("Idempotency-Key", key.toString())
            method(method, body?.toString()?.toRequestBody("application/json".toMediaType()))
        }.build()
        http.newCall(request).execute().use {
            if (!it.isSuccessful) throw ApiError(it.code)
            it.body?.string() ?: throw IOException()
        }
    }

    fun listen(bearer: String, listener: WebSocketListener) =
        http.newWebSocket(request("/ws", bearer).build(), listener)
}
