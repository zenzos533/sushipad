package com.sushionaroll.sushipadstudio;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.AlarmClock;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

public class MainActivity extends Activity {
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean volumePageTurns = false;
    private volatile boolean clickerMode = false;
    private volatile boolean isForeground = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(0xFFF5F5F7);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        webView = new WebView(this);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        webView.setBackgroundColor(0xFFF5F5F7);

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), 1001);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
        // 1.2: no always-on UDP listener. In 1.1 it held port 47841 without
        // SO_REUSEADDR for the app's lifetime, so Scan's own bind always failed.
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == 1001 && fileCallback != null) {
            Uri[] out = (res == RESULT_OK && data != null && data.getData() != null)
                ? new Uri[]{ data.getData() } : null;
            fileCallback.onReceiveValue(out);
            fileCallback = null;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    protected void onResume() {
        super.onResume();
        isForeground = true;
    }

    @Override
    protected void onPause() {
        isForeground = false;
        super.onPause();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (clickerMode && isForeground) {
            int code = event.getKeyCode();
            String dir = clickerDirection(code);
            if (dir != null) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    evalJs("window.__onClickerKey && window.__onClickerKey('" + dir + "')");
                }
                return true;
            }
        }
        if (volumePageTurns && isForeground) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    String dir = (code == KeyEvent.KEYCODE_VOLUME_UP) ? "next" : "prev";
                    evalJs("window.__onVolumeKey && window.__onVolumeKey('" + dir + "')");
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    // Keys a Bluetooth clicker, presenter or selfie remote can send. Most send Volume Up or Enter.
    private static String clickerDirection(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_PAGE_UP:
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                return "prev";
            case KeyEvent.KEYCODE_VOLUME_UP:
            case KeyEvent.KEYCODE_VOLUME_DOWN:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_SPACE:
            case KeyEvent.KEYCODE_PAGE_DOWN:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_DPAD_DOWN:
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
            case KeyEvent.KEYCODE_CAMERA:
            case KeyEvent.KEYCODE_FOCUS:
            case KeyEvent.KEYCODE_BUTTON_A:
                return "next";
            default:
                return null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    private String getLocalIp() {
        String fallback = "192.168.1.1";
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String nm = ni.getName() != null ? ni.getName().toLowerCase() : "";
                if (nm.startsWith("ccmni") || nm.startsWith("rmnet") || nm.startsWith("pdp")) continue;
                for (InetAddress addr : Collections.list(ni.getInetAddresses())) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (nm.startsWith("wlan") || nm.startsWith("ap")) return ip;
                        fallback = ip;
                    }
                }
            }
        } catch (Exception ignored) {}
        return fallback;
    }

    private void evalJs(final String js) {
        mainHandler.post(new Runnable() {
            @Override public void run() { webView.evaluateJavascript(js, null); }
        });
    }

    private static String jsEscape(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n").replace("\r", "");
    }

    public class Bridge {
        @JavascriptInterface
        public void setVolumePageTurns(final boolean enabled) {
            volumePageTurns = enabled;
        }

        @JavascriptInterface
        public void setClickerMode(final boolean enabled) {
            clickerMode = enabled;
            mainHandler.post(() -> {
                if (enabled) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public boolean readingForeground() { return isForeground; }

        @JavascriptInterface
        public void hapticPress() { readingHaptic(false); }

        @JavascriptInterface
        public void hapticTick() { readingHaptic(true); }

        private void readingHaptic(boolean applied) {
            mainHandler.post(() -> {
                if (webView == null || !isForeground ||
                    android.provider.Settings.System.getInt(getContentResolver(),
                        android.provider.Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 0) return;
                try {
                    android.os.Vibrator motor = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE);
                    if (motor != null && motor.hasVibrator()) {
                        long ms=applied ? 32 : 18;
                        if (Build.VERSION.SDK_INT >= 26)
                            motor.vibrate(android.os.VibrationEffect.createOneShot(ms, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
                        else motor.vibrate(ms);
                        return;
                    }
                } catch (RuntimeException ignored) {}
                webView.performHapticFeedback(applied ? HapticFeedbackConstants.VIRTUAL_KEY : HapticFeedbackConstants.KEYBOARD_TAP);
            });
        }

        @JavascriptInterface
        public String getPhoneStats() {
            IntentFilter ifilter = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
            Intent bat = registerReceiver(null, ifilter);
            int level = bat != null ? bat.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) : -1;
            int scale = bat != null ? bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
            int pct = (level >= 0 && scale > 0) ? Math.round((level * 100f) / scale) : 85;
            int status = bat != null ? bat.getIntExtra(BatteryManager.EXTRA_STATUS, -1) : -1;
            boolean charging = (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
            String model = Build.MANUFACTURER + " " + Build.MODEL;
            String ip = getLocalIp();
            return "{\"battery\":" + pct + ",\"charging\":" + charging + ",\"model\":\"" + jsEscape(model) + "\",\"phoneIp\":\"" + jsEscape(ip) + "\"}";
        }

        /**
         * Alarm sound. The Kindle Paperwhite has no speaker, so a switched-on Kindle alarm is
         * handed to this phone's own Clock app, which rings it even when the Kindle is asleep
         * or off Wi-Fi. everyDay matches the Kindle daemon, which rings every switched-on
         * alarm every day. Codes: 200 handed to the Clock app, 400 bad time, 404 no Clock app
         * takes alarm requests, 500 refused.
         */
        @JavascriptInterface
        public void setPhoneAlarm(final String cbId, final int hour, final int minutes, final String label, final boolean everyDay) {
            if (hour < 0 || hour > 23 || minutes < 0 || minutes > 59) {
                evalJs("window.__nativeCb('" + jsEscape(cbId) + "',400,'')");
                return;
            }
            mainHandler.post(new Runnable() {
                @Override public void run() {
                    int code = 200;
                    try {
                        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM);
                        i.putExtra(AlarmClock.EXTRA_HOUR, hour);
                        i.putExtra(AlarmClock.EXTRA_MINUTES, minutes);
                        String msg = label == null ? "" : label.trim();
                        if (msg.length() > 60) msg = msg.substring(0, 60);
                        if (msg.length() > 0) i.putExtra(AlarmClock.EXTRA_MESSAGE, msg);
                        if (everyDay) {
                            ArrayList<Integer> days = new ArrayList<Integer>();
                            for (int d = Calendar.SUNDAY; d <= Calendar.SATURDAY; d++) days.add(d);
                            i.putExtra(AlarmClock.EXTRA_DAYS, days);
                        }
                        i.putExtra(AlarmClock.EXTRA_SKIP_UI, true);
                        startActivity(i);
                    } catch (ActivityNotFoundException e) {
                        code = 404;
                    } catch (RuntimeException e) {
                        code = 500;
                    }
                    evalJs("window.__nativeCb('" + jsEscape(cbId) + "'," + code + ",'')");
                }
            });
        }

        @JavascriptInterface
        public void showPhoneAlarms() {
            mainHandler.post(new Runnable() {
                @Override public void run() {
                    try { startActivity(new Intent(AlarmClock.ACTION_SHOW_ALARMS)); } catch (RuntimeException ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void httpRequest(final String cbId, final String method, final String urlStr, final String body) {
            pool.execute(new Runnable() {
                @Override public void run() {
                    HttpURLConnection conn = null;
                    boolean connected = false;
                    try {
                        URL url = new URL(urlStr);
                        android.net.Network route = ("http".equals(url.getProtocol()) && url.getPort()==47840) ? wifiRoute(url.getHost()) : null;
                        InetAddress hotspot = route == null ? hotspotSource(url) : null;
                        if (hotspot != null) { hotspotRequest(cbId, method, url, body, hotspot); return; }
                        conn = (HttpURLConnection) (route != null ? route.openConnection(url, java.net.Proxy.NO_PROXY) : (url.getPort()==47840 ? url.openConnection(java.net.Proxy.NO_PROXY) : url.openConnection()));
                        conn.setRequestMethod(method);
                        conn.setConnectTimeout(3500);
                        // The Kindle serves one client at a time (up to 8 s each), so a write may queue.
                        conn.setReadTimeout("POST".equals(method) ? 9000 : 4500);
                        conn.setUseCaches(false);
                        conn.setInstanceFollowRedirects(false);
                        byte[] bytes = null;
                        if (body != null && body.length() > 0 && "POST".equals(method)) {
                            bytes = body.getBytes(StandardCharsets.UTF_8);
                            conn.setDoOutput(true);
                            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                            conn.setFixedLengthStreamingMode(bytes.length);
                        }
                        conn.connect();
                        connected = true;
                        if (bytes != null) {
                            try (OutputStream os = conn.getOutputStream()) { os.write(bytes); }
                        }
                        int code = conn.getResponseCode();
                        InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                        StringBuilder sb = new StringBuilder();
                        if (is != null) {
                            try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                                String line;
                                while ((line = br.readLine()) != null) sb.append(line);
                            }
                        }
                        evalJs("window.__nativeCb('" + jsEscape(cbId) + "'," + code + ",'" + jsEscape(sb.toString()) + "')");
                    } catch (Exception e) {
                        evalJs("window.__nativeCb('" + jsEscape(cbId) + "'," + (connected ? -2 : -1) + ",'"
                            + jsEscape(e.getClass().getSimpleName() + ": " + e.getMessage()) + "')");
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
            });
        }

        @JavascriptInterface
        public void discoverKindle(final String cbId, final String savedIp) {
            findLinkedKindle(cbId, savedIp, "");
        }

        /**
         * Permanent link. Finds the Kindle whose pairing ID equals pairedId (any SushiPad
         * when pairedId is empty): remembered address first, then UDP announcements on
         * 47841, then a bounded sweep of this phone's own Wi-Fi subnet (routers that drop
         * broadcasts). Callback value is "ip|id". Codes: 200 found, 404 not on this Wi-Fi,
         * 409 busy, 412 no Wi-Fi client link and the remembered address did not answer, 500 error.
         */
        @JavascriptInterface
        public void findLinkedKindle(final String cbId, final String savedIp, final String pairedId) {
            if(!discoveryBusy.compareAndSet(false,true)){
                evalJs("window.__nativeCb('"+jsEscape(cbId)+"',409,'')");
                return;
            }
            final String want=pairedId==null?"":pairedId.trim().toLowerCase();
            pool.execute(() -> {
                int code=404;
                String value="";
                android.net.wifi.WifiManager.MulticastLock lock=null;
                try {
                    android.net.ConnectivityManager cm=(android.net.ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
                    android.net.Network wifi=null;
                    android.net.LinkAddress address=null;
                    if(cm!=null) for(android.net.Network nw:cm.getAllNetworks()){
                        android.net.NetworkCapabilities cap=cm.getNetworkCapabilities(nw);
                        android.net.LinkProperties lp=cm.getLinkProperties(nw);
                        if(cap==null||lp==null||!cap.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI))continue;
                        for(android.net.LinkAddress a:lp.getLinkAddresses())if(a.getAddress() instanceof Inet4Address){ wifi=nw;address=a;break; }
                        if(wifi!=null)break;
                    }
                    String[] found=null;
                    if(wifi==null){
                        // Phone is a hotspot or has no Wi-Fi client link: only the remembered
                        // address can be tried, over the default route. Not verified on hardware.
                        String id=probeKindle(null,savedIp,1200);
                        if(id!=null&&idMatches(want,id))found=new String[]{savedIp,id};
                        else code=412;
                    } else {
                        String id=isPeer(savedIp,address)?probeKindle(wifi,savedIp,700):null;
                        if(id!=null&&idMatches(want,id))found=new String[]{savedIp,id};
                        else {
                            android.net.wifi.WifiManager wm=(android.net.wifi.WifiManager)getApplicationContext().getSystemService(WIFI_SERVICE);
                            if(wm!=null)try{lock=wm.createMulticastLock("SushiPadDiscovery");lock.setReferenceCounted(false);lock.acquire();}catch(Exception ignored){}
                            try(DatagramSocket socket=new DatagramSocket(null)){
                                socket.setReuseAddress(true);socket.bind(new java.net.InetSocketAddress(47841));
                                long until=android.os.SystemClock.elapsedRealtime()+6000;
                                int attempts=0;
                                while(found==null&&android.os.SystemClock.elapsedRealtime()<until&&attempts<6){
                                    int ms=(int)Math.max(1,until-android.os.SystemClock.elapsedRealtime());
                                    socket.setSoTimeout(ms);
                                    byte[] bytes=new byte[64];DatagramPacket packet=new DatagramPacket(bytes,bytes.length);
                                    try{socket.receive(packet);}catch(java.net.SocketTimeoutException end){break;}
                                    String announcement=new String(bytes,0,packet.getLength(),StandardCharsets.US_ASCII);
                                    if(!"SUSHIPAD:47840".equals(announcement)||!(packet.getAddress() instanceof Inet4Address))continue;
                                    String host=packet.getAddress().getHostAddress();
                                    if(!isPeer(host,address))continue;
                                    attempts++;
                                    String heard=probeKindle(wifi,host,700);
                                    if(heard!=null&&idMatches(want,heard))found=new String[]{host,heard};
                                }
                            }catch(java.io.IOException listenFailed){/* fall through to the subnet sweep */}
                            if(found==null)found=sweepSubnet(wifi,address,want);
                        }
                    }
                    if(found!=null){code=200;value=found[0]+"|"+found[1];}
                }catch(Exception ignored){code=500;}
                finally{
                    if(lock!=null&&lock.isHeld())lock.release();
                    discoveryBusy.set(false);
                    evalJs("window.__nativeCb('"+jsEscape(cbId)+"',"+code+",'"+jsEscape(value)+"')");
                }
            });
        }
    }
    private final java.util.concurrent.atomic.AtomicBoolean discoveryBusy=new java.util.concurrent.atomic.AtomicBoolean();
    /** The Wi-Fi network when host is a peer on this phone's Wi-Fi subnet, else null (default route). */
    private android.net.Network wifiRoute(String host) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return null;
            for (android.net.Network nw : cm.getAllNetworks()) {
                android.net.NetworkCapabilities cap = cm.getNetworkCapabilities(nw);
                android.net.LinkProperties lp = cm.getLinkProperties(nw);
                if (cap == null || lp == null || !cap.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) continue;
                for (android.net.LinkAddress a : lp.getLinkAddresses())
                    if (a.getAddress() instanceof Inet4Address && isPeer(host, a)) return nw;
            }
        } catch (Exception ignored) {}
        return null;
    }

    // On a phone-hosted hotspot there is no client WIFI Network to bind to.
    // Use the phone's downstream address for this one explicitly selected peer.
    private InetAddress hotspotSource(URL url) {
        if (!"http".equals(url.getProtocol()) || url.getPort() != 47840 ||
            !url.getHost().matches("[0-9]{1,3}([.][0-9]{1,3}){3}")) return null;
        try {
            java.util.Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface nic = interfaces.nextElement();
                if (!nic.isUp() || !nic.getName().matches("(ap|softap|swlan)[0-9]+")) continue;
                for (java.net.InterfaceAddress a : nic.getInterfaceAddresses()) {
                    if (a.getAddress() instanceof Inet4Address &&
                        isPeerAddress(url.getHost(), a.getAddress(), a.getNetworkPrefixLength())) return a.getAddress();
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private void hotspotRequest(String cbId, String method, URL url, String body, InetAddress source) throws Exception {
        String path = url.getFile();
        if (!("GET".equals(method) || "POST".equals(method)) || path == null ||
            !path.startsWith("/api/") || path.indexOf('\r') >= 0 || path.indexOf('\n') >= 0)
            throw new java.io.IOException("Unsupported Kindle request");
        byte[] bytes = body == null || !"POST".equals(method) ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
        try (java.net.Socket socket = new java.net.Socket(java.net.Proxy.NO_PROXY)) {
            socket.bind(new java.net.InetSocketAddress(source, 0));
            socket.connect(new java.net.InetSocketAddress(url.getHost(), url.getPort()), 3500);
            socket.setSoTimeout("POST".equals(method) ? 9000 : 4500);
            OutputStream out = socket.getOutputStream();
            String head = method + " " + path + " HTTP/1.0\r\nHost: " + url.getHost() + ":47840\r\nConnection: close\r\n";
            if ("POST".equals(method)) head += "Content-Type: application/json; charset=utf-8\r\nContent-Length: " + bytes.length + "\r\n";
            out.write((head + "\r\n").getBytes(StandardCharsets.US_ASCII)); out.write(bytes); out.flush();
            InputStream in = new java.io.BufferedInputStream(socket.getInputStream());
            String line = readLocalHeader(in);
            if (!line.matches("HTTP/1[.][01] [0-9]{3}( .*)?")) throw new java.io.IOException("Invalid Kindle response");
            int code = Integer.parseInt(line.substring(9,12));
            int expected = -1;
            for (int i=0; ; i++) {
                if (i>=64) throw new java.io.IOException("Too many response headers");
                String h = readLocalHeader(in);
                if (h.isEmpty()) break;
                if (h.regionMatches(true,0,"Content-Length:",0,15)) expected = Integer.parseInt(h.substring(15).trim());
            }
            if (expected<0 || expected>8*1024*1024) throw new java.io.IOException("Invalid Kindle response size");
            java.io.ByteArrayOutputStream data = new java.io.ByteArrayOutputStream(Math.min(expected,16384));
            byte[] buf = new byte[4096];
            while (data.size()<expected) {
                int n=in.read(buf,0,Math.min(buf.length,expected-data.size()));
                if(n<0) throw new java.io.EOFException("Incomplete Kindle response");
                data.write(buf,0,n);
            }
            evalJs("window.__nativeCb('" + jsEscape(cbId) + "'," + code + ",'" + jsEscape(data.toString("UTF-8")) + "')");
        }
    }

    private static String readLocalHeader(InputStream in) throws java.io.IOException {
        StringBuilder b = new StringBuilder();
        for(int i=0;i<4096;i++) {
            int v=in.read();
            if(v<0) throw new java.io.EOFException("Incomplete Kindle headers");
            if(v=='\n') return b.toString();
            if(v!='\r') b.append((char)v);
        }
        throw new java.io.IOException("Oversized Kindle header");
    }

    private static boolean isPeer(String host,android.net.LinkAddress address){
        return address != null && isPeerAddress(host, address.getAddress(), address.getPrefixLength());
    }
    private static boolean isPeerAddress(String host, InetAddress local, int prefix){
        if(host==null||!host.matches("[0-9]{1,3}([.][0-9]{1,3}){3}")||local==null||prefix<=0||prefix>32)return false;
        try{
            byte[] a=local.getAddress(),b=InetAddress.getByName(host).getAddress();
            if(b.length!=4||java.util.Arrays.equals(a,b)||(b[0]&255)==0||(b[0]&255)==127||(b[0]&255)>=224)return false;
            for(int i=0;i<prefix;i++)if(((a[i/8]^b[i/8])&(128>>(i%8)))!=0)return false;
            return true;
        }catch(Exception ignored){return false;}
    }
    private static boolean idMatches(String want,String id){
        return want==null||want.isEmpty()||want.equals(id);
    }
    /**
     * Returns the Kindle's pairing ID ("" for a SushiPad daemon that predates IDs), or null
     * when the host is not a SushiPad. 1.1 also required a "ringing" key, which the daemon
     * omits whenever no alarm is ringing, so the genuine Kindle was always rejected.
     */
    private static String probeKindle(android.net.Network wifi,String host,int connectMs){
        if(host==null||!host.matches("[0-9]{1,3}([.][0-9]{1,3}){3}"))return null;
        HttpURLConnection c=null;
        try{
            URL url=new URL("http://"+host+":47840/api/ping");
            c=(HttpURLConnection)(wifi!=null?wifi.openConnection(url,java.net.Proxy.NO_PROXY):url.openConnection(java.net.Proxy.NO_PROXY));
            c.setConnectTimeout(connectMs);c.setReadTimeout(900);c.setInstanceFollowRedirects(false);c.setUseCaches(false);
            if(c.getResponseCode()!=200)return null;
            try(InputStream in=c.getInputStream();java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream()){
                byte[] b=new byte[1024];int n;while((n=in.read(b))!=-1){if(out.size()+n>16384)return null;out.write(b,0,n);}
                org.json.JSONObject payload=new org.json.JSONObject(out.toString("UTF-8"));
                if(!payload.optBoolean("ok",false))return null;
                boolean sushi=payload.optInt("port")==47840 ||
                    (payload.optString("version").matches("v?[0-9]{8}_[0-9]{4}([A-Za-z0-9_-]{0,30})") &&
                     payload.has("stateRev") && payload.has("alwaysOn"));
                if(!sushi)return null;
                String id=payload.optString("id","").toLowerCase();
                return id.matches("[0-9a-f]{16}")?id:"";
            }
        }catch(Exception ignored){return null;}
        finally{if(c!=null)c.disconnect();}
    }
    /** Probes port 47840 on this phone's own /24 (narrower if the Wi-Fi prefix is narrower). LAN only. */
    private static String[] sweepSubnet(final android.net.Network wifi,final android.net.LinkAddress address,final String want){
        byte[] me=address.getAddress().getAddress();
        if(me.length!=4)return null;
        final AtomicReference<String[]> hit=new AtomicReference<>();
        ExecutorService sweep=Executors.newFixedThreadPool(32);
        try{
            java.util.List<java.util.concurrent.Future<?>> jobs=new java.util.ArrayList<>();
            for(int i=1;i<255;i++){
                final String host=(me[0]&255)+"."+(me[1]&255)+"."+(me[2]&255)+"."+i;
                if(!isPeer(host,address))continue;
                jobs.add(sweep.submit(() -> {
                    if(hit.get()!=null)return;
                    String id=probeKindle(wifi,host,400);
                    if(id!=null&&idMatches(want,id))hit.compareAndSet(null,new String[]{host,id});
                }));
            }
            long deadline=android.os.SystemClock.elapsedRealtime()+8000;
            for(java.util.concurrent.Future<?> f:jobs){
                long left=deadline-android.os.SystemClock.elapsedRealtime();
                if(hit.get()!=null||left<=0)break;
                try{f.get(left,java.util.concurrent.TimeUnit.MILLISECONDS);}catch(Exception ignored){}
            }
        }finally{sweep.shutdownNow();}
        return hit.get();
    }
}
