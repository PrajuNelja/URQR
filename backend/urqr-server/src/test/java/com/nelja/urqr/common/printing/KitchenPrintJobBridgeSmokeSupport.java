package com.nelja.urqr.common.printing;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

/** Opt-in smoke: actual backend-generated JSON -> actual bridge process -> localhost TCP printers. */
final class KitchenPrintJobBridgeSmokeSupport {
    private static final String ENV = "URQR_TASK3_BRIDGE_SMOKE_EXE";
    private static final ObjectMapper JSON = new ObjectMapper();

    private KitchenPrintJobBridgeSmokeSupport() { }

    static void verifyIfConfigured(JsonNode grill, JsonNode beverage, JsonNode additionalRound) {
        try {
            verify(grill, beverage, additionalRound);
        } catch (Exception error) {
            throw new IllegalStateException("Actual isolated bridge smoke failed", error);
        }
    }

    private static void verify(JsonNode grill, JsonNode beverage, JsonNode additionalRound) throws Exception {
        String executable = System.getenv(ENV);
        if (executable == null || executable.isBlank()) {
            System.out.println("[TASK3 SMOKE] Actual bridge process test not requested (ordinary persistence test).");
            return;
        }
        Path binary = Path.of(executable).toAbsolutePath().normalize();
        assertTrue(Files.isRegularFile(binary), "Isolated Go bridge executable does not exist");
        Path temp = Files.createTempDirectory("urqr-task3-bridge-smoke-");
        Path spool = temp.resolve("spool");
        Files.createDirectory(spool);
        Path log = temp.resolve("bridge.log");
        Process bridge = null;
        WebSocket ws = null;
        // IPv4 localhost, explicit new listeners. No physical printer or existing bridge endpoint.
        try (ServerSocket kitchen = listener(); ServerSocket drinks = listener();
             ServerSocket unusedCounter = listener()) {
            int httpPort;
            int wsPort;
            // Reserve distinct ephemeral endpoints before starting the subprocess.
            try (ServerSocket httpReservation = listener(); ServerSocket wsReservation = listener()) {
                httpPort = httpReservation.getLocalPort();
                wsPort = wsReservation.getLocalPort();
            }
            String routes = JSON.writeValueAsString(List.of(
                    Map.of("tenantId", "PRACLEAN001", "printerId", "printer-a", "stationId", "GRILL",
                            "documentType", "kot", "host", "127.0.0.1", "port", kitchen.getLocalPort()),
                    Map.of("tenantId", "PRACLEAN001", "printerId", "printer-b", "stationId", "BEVERAGES",
                            "documentType", "kot", "host", "127.0.0.1", "port", drinks.getLocalPort())));
            ProcessBuilder builder = new ProcessBuilder(binary.toString());
            builder.directory(temp.toFile());
            builder.redirectErrorStream(true);
            builder.redirectOutput(log.toFile());
            Map<String, String> env = builder.environment();
            env.put("BRIDGE_BIND_HOST", "127.0.0.1");
            env.put("BRIDGE_PORT", Integer.toString(httpPort));
            env.put("WS_PORT", Integer.toString(wsPort));
            env.put("PRINTER_HOST", "127.0.0.1");
            env.put("PRINTER_PORT", Integer.toString(unusedCounter.getLocalPort()));
            env.put("BRIDGE_SPOOL_DIR", spool.toString());
            env.put("URQR_PRINTER_ROUTES", routes);
            bridge = builder.start();

            HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
            awaitHealth(bridge, client, httpPort, wsPort, unusedCounter.getLocalPort(), log);
            Inbox inbox = new Inbox();
            ws = client.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(5))
                    .buildAsync(URI.create("ws://127.0.0.1:" + wsPort + "/ws"), inbox)
                    .get(10, TimeUnit.SECONDS);

            verifyJob(ws, inbox, kitchen, grill, "Paneer Tikka", "Lime Soda");
            verifyJob(ws, inbox, drinks, beverage, "Lime Soda", "Paneer Tikka");
            verifyJob(ws, inbox, drinks, additionalRound, "Lime Soda", "Paneer Tikka");
            assertNoDuplicate(kitchen);
            assertNoDuplicate(drinks);
            System.out.println("[TASK3 SMOKE] PASS: Actual PostgreSQL-generated initial kitchen job reached Printer A.");
            System.out.println("[TASK3 SMOKE] PASS: Actual PostgreSQL-generated initial beverage job reached Printer B.");
            System.out.println("[TASK3 SMOKE] PASS: Separate additional-round job reached Printer B.");
            System.out.println("[TASK3 SMOKE] PASS: Same-job retry returned ROUTED_SENT without immediate duplicate output.");
            System.out.println("[TASK3 SMOKE] Temporary bridge log: " + log);
        } finally {
            if (ws != null) ws.abort();
            if (bridge != null && bridge.isAlive()) {
                bridge.destroy();
                if (!bridge.waitFor(5, TimeUnit.SECONDS)) {
                    bridge.destroyForcibly();
                    bridge.waitFor(5, TimeUnit.SECONDS);
                }
            }
        }
    }

    private static ServerSocket listener() throws IOException {
        // Do not rely on the host system's IPv6/IPv4 preference.
        return new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
    }

    private static void awaitHealth(Process bridge, HttpClient http, int port, int wsPort,
            int counterPort, Path log) throws Exception {
        URI health = URI.create("http://127.0.0.1:" + port + "/status");
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        while (System.nanoTime() < deadline) {
            if (!bridge.isAlive()) fail("Isolated bridge exited; inspect synthetic test log: " + log);
            try {
                HttpResponse<String> response = http.send(HttpRequest.newBuilder(health)
                        .timeout(Duration.ofSeconds(2)).GET().build(), HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() == 200 && bridge.isAlive()) {
                    JsonNode status = JSON.readTree(response.body());
                    assertEquals("urqr-bridge", status.path("service").asText(), "Unexpected status service");
                    assertEquals(Integer.toString(port), status.path("httpPort").asText(), "Unexpected HTTP port");
                    assertEquals(Integer.toString(wsPort), status.path("wsPort").asText(), "Unexpected WS port");
                    assertEquals("127.0.0.1:" + counterPort, status.path("printerTarget").asText(),
                            "Unexpected counter target; refusing to send any print requests");
                    return;
                }
            } catch (IOException ignored) {
                // Expected during isolated process startup.
            }
            Thread.sleep(150);
        }
        fail("Isolated bridge did not become live; inspect synthetic test log: " + log);
    }

    private static void verifyJob(WebSocket ws, Inbox inbox, ServerSocket printer, JsonNode request,
            String expectedItem, String unexpectedItem) throws Exception {
        JsonNode pending = send(ws, inbox, request);
        assertEquals("ROUTED_PENDING", pending.path("status").asText());
        assertTrue(pending.path("queued").asBoolean(), "Initial job must be durably queued");
        assertFalse(pending.path("success").asBoolean(), "A queued job is not physically printed");
        printer.setSoTimeout(15_000);
        String escpos;
        try (Socket connection = printer.accept()) {
            connection.setSoTimeout(15_000);
            escpos = new String(connection.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
        assertTrue(escpos.contains(expectedItem), "Station output omitted its expected item");
        assertFalse(escpos.contains(unexpectedItem), "Station output contained another station's item");
        JsonNode sent = send(ws, inbox, request);
        assertEquals("ROUTED_SENT", sent.path("status").asText(), "Retry must recognize completed logical job");
        assertTrue(sent.path("success").asBoolean());
    }

    private static JsonNode send(WebSocket ws, Inbox inbox, JsonNode request) throws Exception {
        ws.sendText(JSON.writeValueAsString(request), true).get(5, TimeUnit.SECONDS);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
        while (System.nanoTime() < deadline) {
            Throwable error = inbox.failure.get();
            if (error != null) throw new IllegalStateException("Isolated bridge WebSocket failed", error);
            String text = inbox.messages.poll(250, TimeUnit.MILLISECONDS);
            if (text == null) continue;
            JsonNode response = JSON.readTree(text);
            if (request.path("printJobId").asText().equals(response.path("printJobId").asText())) {
                assertEquals(request.path("orderId").asText(), response.path("orderId").asText());
                assertEquals(request.path("printerId").asText(), response.path("printerId").asText());
                return response;
            }
            if (response.path("success").isBoolean() && !response.path("success").asBoolean()) {
                fail("Isolated bridge rejected a database-generated job: " + response.path("status").asText());
            }
        }
        throw new IllegalStateException("Timed out waiting for the matching routed print response");
    }

    private static void assertNoDuplicate(ServerSocket printer) throws IOException {
        printer.setSoTimeout(600);
        try (Socket unexpected = printer.accept()) {
            fail("Unexpected repeated TCP print connection");
        } catch (SocketTimeoutException expected) {
            // Expected: no immediate replay of the already completed jobs.
        }
    }

    private static final class Inbox implements WebSocket.Listener {
        private final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        private final AtomicReference<Throwable> failure = new AtomicReference<>();
        private final StringBuilder buffer = new StringBuilder();

        @Override public void onOpen(WebSocket webSocket) { webSocket.request(1); }

        @Override public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            buffer.append(data);
            if (last) {
                messages.offer(buffer.toString());
                buffer.setLength(0);
            }
            webSocket.request(1);
            return null;
        }

        @Override public void onError(WebSocket webSocket, Throwable error) { failure.set(error); }
    }
}
