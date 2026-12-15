-- SushiPad OS Standalone Local HTTP & Alarm/Sync Daemon (LuaJIT + LuaSocket + dkjson)
package.path = "/var/tmp/kp_runtime/common/?.lua;/var/tmp/kp_runtime/common/?/init.lua;" .. package.path
package.cpath = "/var/tmp/kp_runtime/common/?.so;" .. package.cpath

local socket = require("socket")
local json = require("dkjson")

local BASE = "/mnt/us/kindlepad"
local APP_DIR = BASE .. "/app"
local RAM_APP_DIR = "/var/tmp/kp_app"
local RAM_ART_DIR = "/var/tmp/kp_artworks"
local STATE_FILE = BASE .. "/state.json"
local FOLIO_FILE = BASE .. "/folio_data.json"
local WEATHER_FILE = BASE .. "/weather_cache.json"
local CHIME_WAV = BASE .. "/audio/alarm_chime.wav"

local function read_file(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local d = f:read("*a")
    f:close()
    return d
end

local function write_file(path, data)
    local f = io.open(path, "wb")
    if not f then return false end
    f:write(data)
    f:close()
    return true
end

-- Keep small artwork responses and the selected lock art available through
-- sleep/USB transitions, just as the app bundle is already served from RAM.
os.execute("mkdir -p /var/tmp/kp_artworks/portrait /var/tmp/kp_artworks/landscape /var/tmp/kp_artworks/landscape_rot /var/tmp/kp_artworks/thumbs")
local art_cache_sizes, art_cache_bytes = {}, 0
local function read_artwork(rel, refresh)
    local folder, name = rel:match("^([%w_]+)/([^/]+)$")
    if not folder or (folder ~= "portrait" and folder ~= "landscape" and folder ~= "landscape_rot" and folder ~= "thumbs") or
        name:find("..", 1, true) or not name:match("^[%w%._%- ]+$") then return nil end
    local cached = RAM_ART_DIR .. "/" .. rel
    if not refresh then
        local data = read_file(cached)
        if data and #data > 0 then return data end
    end
    local data = read_file(BASE .. "/artworks/" .. rel)
    if data and #data > 0 then
        local previous = art_cache_sizes[rel] or 0
        if refresh or (#data <= 2 * 1024 * 1024 and art_cache_bytes - previous + #data <= 8 * 1024 * 1024) then
            if write_file(cached, data) then
                art_cache_bytes = art_cache_bytes - previous + #data
                art_cache_sizes[rel] = #data
            end
        end
        return data
    end
    return read_file(cached)
end

-- Permanent phone link: a random 64-bit pairing ID, created once and kept in
-- /mnt/us/kindlepad/device_id.txt. Not derived from the serial. Returned only
-- after it is persisted, so a USB-mounted /mnt/us never yields a throwaway ID.
local DEVICE_ID_FILE = BASE .. "/device_id.txt"
local device_id_cache = nil
local function device_id()
    if device_id_cache then return device_id_cache end
    local saved = (read_file(DEVICE_ID_FILE) or ""):match("^(%x+)%s*$")
    if saved and #saved == 16 then device_id_cache = saved:lower(); return device_id_cache end
    local rnd = io.open("/dev/urandom", "rb")
    local bytes = rnd and rnd:read(8)
    if rnd then rnd:close() end
    if not bytes or #bytes ~= 8 then return nil end
    local fresh = bytes:gsub(".", function(c) return string.format("%02x", c:byte()) end)
    if write_file(DEVICE_ID_FILE, fresh .. "\n") and (read_file(DEVICE_ID_FILE) or ""):find(fresh, 1, true) then
        device_id_cache = fresh
    end
    return device_id_cache
end

local function url_decode(s)
    if not s then return "" end
    s = s:gsub("+", " ")
    return s:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
end

local state = {
    currentPage = 1,
    wpm = 265,
    readingMinsToday = 0,
    streakDays = 1,
    lockScreenArt = "catfishing_again_1.png",
    orientation = "P",
    fontFamily = "serif",
    fontSize = 30,
    marginPx = 36,
    lineHeight = 1.48,
    folioHost = "192.168.1.6:47842",
    alwaysOn = false,
    bookmarks = { { page = 1, chapter = "Part One", note = "Start of Sapiens" } },
    highlights = {},
    alarms = { { id = 1, hour = 7, min = 30, label = "Morning Read", on = true, daily = true } }
}

local raw_state = read_file(STATE_FILE)
if raw_state then
    local parsed = json.decode(raw_state)
    if type(parsed) == "table" then
        for k, v in pairs(parsed) do state[k] = v end
    end
end
if not state.folioHost or state.folioHost == "" or tostring(state.folioHost):match("^192%.168%.1%.100") then
    state.folioHost = "192.168.1.6:47842"
end

local running_ver = (read_file("/var/tmp/kp_running_version") or read_file(APP_DIR .. "/BUILD_VERSION.txt") or "unknown"):gsub("%s+$", "")
local state_rev = 1
local last_folio_sync = os.time()
local last_keepalive = os.time()
local last_ver_check = os.time()
local last_alarm_key = ""

-- Coordinated Layout & Live Reading Control Protocol (optional module with safe fallback)
local native_ctrl = nil
do
    local fn = loadfile("/var/tmp/kp_native_controls.lua") or loadfile(BASE .. "/native_controls.lua")
    if fn then
        local ok, factory = pcall(fn)
        if ok and type(factory) == "function" then
            local ok2, inst = pcall(factory, read_file)
            if ok2 and type(inst) == "table" then native_ctrl = inst end
        end
    end
end
local control = nil
do
    local fn = loadfile("/var/tmp/kp_control.lua") or loadfile(BASE .. "/control.lua")
    if fn then
        local ok, factory = pcall(fn)
        if ok and type(factory) == "function" then
            local ok2, inst = pcall(factory, {
                json = json,
                socket = socket,
                state = state,
                state_file = STATE_FILE,
                read = read_file,
                write = write_file,
                id = device_id,
                bump = function() state_rev = state_rev + 1 end,
                native = native_ctrl
            })
            if ok2 and type(inst) == "table" then control = inst end
        end
    end
end
local HTTP_STATUS = {
    [200] = "200 OK",
    [202] = "202 Accepted",
    [400] = "400 Bad Request",
    [404] = "404 Not Found",
    [409] = "409 Conflict",
    [422] = "422 Unprocessable Entity",
    [503] = "503 Service Unavailable"
}
local ringing_alarm = nil
local snooze_until = nil
local ring_deadline = nil
local first_ui_capture_at = nil
local first_ui_capture_scheduled = false

-- A single bounded framebuffer capture distinguishes missing WebKit paint
-- from missing panel updates on the next hardware run. Refreshing does not
-- draw over the app: FBInk only submits the existing framebuffer to the panel.
local function capture_ui_and_refresh()
    local meta = { "version=" .. running_ver, "date=" .. os.date("%Y-%m-%d %H:%M:%S") }
    for _, name in ipairs({ "virtual_size", "bits_per_pixel", "stride", "pan", "rotate" }) do
        meta[#meta + 1] = name .. "=" .. (read_file("/sys/class/graphics/fb0/" .. name) or "unavailable"):gsub("%s+$", "")
    end
    write_file(BASE .. "/diag_framebuffer.txt", table.concat(meta, "\n") .. "\n")
    os.execute("(dd if=/dev/fb0 of=/mnt/us/kindlepad/diag_framebuffer.raw bs=1024 count=8192; " ..
        "/var/tmp/kp_runtime/fbink -q -f -s) >/mnt/us/kindlepad/diag_refresh.log 2>&1 &")
end

local function apply_always_on()
    local on = (state.alwaysOn == true) and 1 or 0
    os.execute("lipc-set-prop com.lab126.powerd preventScreenSaver " .. tostring(on) .. " >/dev/null 2>&1 &")
end

local function sync_folio_bg()
    local host = tostring(state.folioHost or "192.168.1.6:47842"):gsub("[^%w%.:%-]", "")
    local tmp = "/var/tmp/kp_folio_sync.json"
    os.execute("curl -s --max-time 4 'http://" .. host .. "/sync' -o '" .. tmp .. "' 2>/dev/null")
    local raw = read_file(tmp)
    if raw and #raw > 30 then
        local parsed = json.decode(raw)
        if type(parsed) == "table" and type(parsed.notebooks) == "table" then
            parsed.syncedAt = os.date("%H:%M")
            write_file(FOLIO_FILE, json.encode(parsed))
            return true
        end
    end
    return false
end

-- Download into a complete candidate directory. Never serve partial downloads.
local function command_ok(cmd)
    local result = os.execute(cmd)
    return result == 0 or result == true
end

local function sync_ota_bg()
    local host = tostring(state.folioHost or "192.168.1.6:47842"):gsub("[^%w%.:%-]", "")
    local function fetch(rel, dest)
        os.remove(dest)
        return command_ok("curl -f -s --max-time 6 'http://" .. host .. "/app/" .. rel .. "' -o '" .. dest .. "' 2>/dev/null")
    end
    local vtmp = "/var/tmp/kp_ota_ver.txt"
    if not fetch("BUILD_VERSION.txt", vtmp) then return false end
    local rv = (read_file(vtmp) or ""):gsub("%s+$", "")
    if not rv:match("^20%d%d%d%d%d%d_%d%d%d%d$") or rv <= running_ver then return false end
    local stage = BASE .. "/app.candidate"
    local previous = BASE .. "/app.previous"
    if not command_ok("rm -rf '" .. stage .. "' && cp -R '" .. APP_DIR .. "' '" .. stage .. "'") then return false end
    local files = { "index.html", "style.css", "app.js", "config.xml" }
    for _, fn in ipairs(files) do
        if not fetch(fn, stage .. "/" .. fn) then return false end
        local data = read_file(stage .. "/" .. fn) or ""
        if #data < 20 or data:match("^%s*<[Hh]1") then return false end
    end
    -- Both entry points must agree with the advertised version, and the
    -- server must still advertise the same batch after all downloads finish.
    if not (read_file(stage .. "/app.js") or ""):find('var KP_VERSION = "' .. rv .. '";', 1, true) then return false end
    if not (read_file(stage .. "/index.html") or ""):find("app.js?v=" .. rv, 1, true) then return false end
    if not fetch("BUILD_VERSION.txt", vtmp) or (read_file(vtmp) or ""):gsub("%s+$", "") ~= rv then return false end
    if not write_file(stage .. "/BUILD_VERSION.txt", rv .. "\n") then return false end
    if not command_ok("rm -rf '" .. previous .. "'") then return false end
    if not os.rename(APP_DIR, previous) then return false end
    if not os.rename(stage, APP_DIR) then
        os.rename(previous, APP_DIR)
        return false
    end
    -- Existing requests still use the unchanged RAM copy until restart.
    os.execute("sync")
    os.execute("sh /mnt/us/documents/Apps/SushiPad.sh >/var/tmp/kp_ota_reload.log 2>&1 &")
    return true
end

local function stop_chime()
    os.remove("/var/tmp/kp_alarm_active")
    local pid = (read_file("/var/tmp/kp_alarm_ring.pid") or ""):match("^(%d+)")
    if pid and (read_file("/proc/" .. pid .. "/cmdline") or ""):find("/var/tmp/kp_alarm_ring.sh", 1, true) then
        os.execute("kill -TERM " .. pid .. " >/dev/null 2>&1")
    end
    ring_deadline = nil
    apply_always_on()
end

local function play_chime_async()
    stop_chime()
    local duration = math.max(5, math.min(600, math.floor(tonumber(state.alarmRingSeconds) or 120)))
    ring_deadline = os.time() + duration
    write_file("/var/tmp/kp_alarm_active", "1\n")
    write_file(BASE .. "/diag_alarm.json", json.encode({ state = "starting", message = "Connecting Bluetooth audio" }))
    os.execute("lipc-set-prop com.lab126.powerd preventScreenSaver 1 >/dev/null 2>&1")
    os.execute("nohup sh /var/tmp/kp_alarm_ring.sh " .. duration .. " >/var/tmp/kp_alarm_runner.log 2>&1 &")
end

local function wake_and_foreground()
    os.execute("lipc-set-prop com.lab126.powerd wakeUp 1 >/dev/null 2>&1 &")
    os.execute("lipc-set-prop com.lab126.appmgrd start app://com.sushionaroll.kindlepad >/dev/null 2>&1 &")
end

local function schedule_next_rtcwake()
    if type(state.alarms) ~= "table" then return end
    local now = os.date("*t")
    local now_sec = os.time(now)
    local best = nil
    for _, a in ipairs(state.alarms) do
        if a.on then
            local target = os.time({
                year = now.year, month = now.month, day = now.day,
                hour = tonumber(a.hour) or 7, min = tonumber(a.min) or 0, sec = 0
            })
            if target <= now_sec then target = target + 86400 end
            if not best or target < best then best = target end
        end
    end
    if snooze_until and (not best or snooze_until < best) then best = snooze_until end
    if best then
        os.execute("rtcwake -m no -t " .. tostring(best) .. " >/dev/null 2>&1 &")
    end
end

local function weather_desc(code)
    if code == 0 then return "Clear Sky"
    elseif code <= 3 then return "Partly Cloudy"
    elseif code <= 48 then return "Mist / Haze"
    elseif code <= 67 then return "Rain"
    elseif code >= 95 then return "Thunderstorm"
    else return "Fair" end
end

local last_cached_art = nil
local function update_lockscreen_ptr()
    local art = tostring(state.lockScreenArt or ""):gsub("%.%.", ""):gsub("[^%w%._%- ]", "")
    if art == "" then
        os.remove(BASE .. "/lockscreen_current.txt")
        os.remove("/var/tmp/kp_lockscreen_current.txt")
        return nil
    end
    local sub = (state.orientation == "L") and "landscape" or "portrait"
    local path = BASE .. "/artworks/" .. sub .. "/" .. art
    write_file(BASE .. "/lockscreen_current.txt", path)
    write_file("/var/tmp/kp_lockscreen_current.txt", path)
    write_file("/var/tmp/kp_lock_orientation", state.orientation == "L" and "L" or "P")
    if art ~= last_cached_art then
        for _, folder in ipairs({ "portrait", "landscape", "landscape_rot" }) do read_artwork(folder .. "/" .. art, true) end
        last_cached_art = art
    end
    return path
end

local function fetch_weather()
    local cached = read_file(WEATHER_FILE)
    local parsed = cached and json.decode(cached) or nil
    local url = "https://api.open-meteo.com/v1/forecast?latitude=23.0225&longitude=72.5714&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto"
    local tmp = "/var/tmp/kp_weather.json"
    os.execute("curl -s --max-time 5 '" .. url .. "' -o '" .. tmp .. "' 2>/dev/null")
    local raw = read_file(tmp)
    if raw and #raw > 20 then
        local d = json.decode(raw)
        if d and d.current then
            local w = {
                city = "Ahmedabad Central",
                temp = math.floor((tonumber(d.current.temperature_2m) or 26) + 0.5),
                desc = weather_desc(tonumber(d.current.weather_code) or 0),
                hi = d.daily and d.daily.temperature_2m_max and math.floor((tonumber(d.daily.temperature_2m_max[1]) or 28) + 0.5) or 28,
                lo = d.daily and d.daily.temperature_2m_min and math.floor((tonumber(d.daily.temperature_2m_min[1]) or 18) + 0.5) or 18,
                updatedAt = os.date("%H:%M"),
                source = "Open-Meteo Live"
            }
            write_file(WEATHER_FILE, json.encode(w))
            return w
        end
    end
    if parsed then
        parsed.source = "Cached Offline"
        return parsed
    end
    return { city = "Ahmedabad Central", temp = 26, desc = "Clear Sky", hi = 28, lo = 18, updatedAt = "Offline", source = "Offline Cache" }
end

local function mime_type(path)
    if path:match("%.html?$") then return "text/html; charset=utf-8"
    elseif path:match("%.css$") then return "text/css; charset=utf-8"
    elseif path:match("%.js$") then return "application/javascript; charset=utf-8"
    elseif path:match("%.json$") then return "application/json; charset=utf-8"
    elseif path:match("%.png$") then return "image/png"
    elseif path:match("%.jpe?g$") then return "image/jpeg"
    elseif path:match("%.svg$") then return "image/svg+xml"
    else return "text/plain; charset=utf-8" end
end

local function send_all(client, data)
    local total = #data
    local sent = 0
    while sent < total do
        local chunk_end = math.min(total, sent + 32768)
        local n, err, partial = client:send(data, sent + 1, chunk_end)
        if n then
            sent = n
        elseif partial and partial > sent then
            sent = partial
        else
            return false, err
        end
    end
    return true
end

local function send_http(client, status, ctype, body)
    body = body or ""
    local hdr = "HTTP/1.1 " .. status .. "\r\n" ..
        "Content-Type: " .. ctype .. "\r\n" ..
        "Content-Length: " .. tostring(#body) .. "\r\n" ..
        "Access-Control-Allow-Origin: *\r\n" ..
        "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" ..
        "Access-Control-Allow-Headers: Content-Type\r\n" ..
        (ctype:match("^image/") and "Cache-Control: private, max-age=300\r\n" or "Cache-Control: no-store, no-cache, must-revalidate, max-age=0\r\n") ..
        "Pragma: no-cache\r\n" ..
        "Expires: 0\r\n" ..
        "Connection: close\r\n\r\n"
    send_all(client, hdr)
    if #body > 0 then send_all(client, body) end
end

local function handle_request(client)
    client:settimeout(8)
    local req_line = client:receive("*l")
    if not req_line then return end
    local method, raw_path = req_line:match("^(%u+)%s+([^%s]+)")
    if not method then return end
    local query = raw_path:match("%?(.*)$") or ""
    local path = raw_path:gsub("%?.*$", "")

    local clen = 0
    while true do
        local line = client:receive("*l")
        if not line or line == "" then break end
        local n = line:match("^[Cc]ontent%-[Ll]ength:%s*(%d+)")
        if n then clen = tonumber(n) or 0 end
    end

    local body = clen > 0 and client:receive(clen) or ""
    if method == "OPTIONS" then
        send_http(client, "204 No Content", "text/plain", "")
        return
    end

    if path == "/api/ping" then
        local ctrl_st = control and select(2, control.handle("GET", "/api/control/status", "", "")) or nil
        send_http(client, "200 OK", "application/json", json.encode({
            ok = true,
            wakeGeneration = (read_file("/var/tmp/kp_wake_generation") or ""):gsub("%s+$", ""),
            version = running_ver,
            stateRev = state_rev,
            alwaysOn = (state.alwaysOn == true),
            date = os.date("%a %d %b %Y"),
            time = os.date("%H:%M"),
            -- json.null keeps the key present when idle (a nil value drops it,
            -- which made Studio 1.1's verifyKindle reject the real Kindle).
            ringing = ringing_alarm or json.null,
            port = 47840,
            id = device_id(),
            epoch = ctrl_st and ctrl_st.epoch or nil,
            protocol = ctrl_st and ctrl_st.protocol or 1,
            layoutRevision = ctrl_st and ctrl_st.layout and ctrl_st.layout.revision or nil,
            audio = json.decode(read_file(BASE .. "/diag_alarm.json") or "{}")
        }))
    elseif control and (path == "/api/control/status" or path == "/api/control/phone" or path == "/api/control/native" or
        path == "/api/layout" or path == "/api/reading/command" or path == "/api/reading/result" or
        path == "/api/reading/chrome" or path == "/api/reading/warmth") then
        local code, res = control.handle(method, path, query, body)
        send_http(client, HTTP_STATUS[code] or (tostring(code) .. " OK"), "application/json", json.encode(res))
    elseif path == "/api/diag" and method == "POST" then
        write_file(BASE .. "/diag_ui.json", body)
        local ui = json.decode(body)
        if not first_ui_capture_scheduled and type(ui) == "table" and ui.version == running_ver and
            type(ui.boxes) == "table" and ui.boxes["card-alarm"] then
            first_ui_capture_scheduled = true
            first_ui_capture_at = socket.gettime() + 1
        end
        send_http(client, "200 OK", "application/json", '{"ok":true}')
    elseif path == "/api/diag" and method == "GET" then
        send_http(client, "200 OK", "application/json", read_file(BASE .. "/diag_ui.json") or "{}")
    elseif path == "/api/state" and method == "GET" then
        send_http(client, "200 OK", "application/json", json.encode(state))
    elseif path == "/api/state" and method == "POST" then
        local incoming = json.decode(body)
        if type(incoming) == "table" then
            if control and control.filter then control.filter(incoming) end
            for k, v in pairs(incoming) do state[k] = v end
            state_rev = state_rev + 1
            write_file(STATE_FILE, json.encode(state))
            schedule_next_rtcwake()
            apply_always_on()
            update_lockscreen_ptr()
        end
        send_http(client, "200 OK", "application/json", json.encode(state))
    elseif path == "/api/weather" then
        send_http(client, "200 OK", "application/json", json.encode(fetch_weather()))
    elseif path == "/api/folio" then
        local raw = read_file(FOLIO_FILE)
        if raw and #raw > 10 then
            send_http(client, "200 OK", "application/json", raw)
        else
            send_http(client, "200 OK", "application/json", '{"notebooks":[],"recent_pages":[],"priorities_and_todos":[]}')
        end
    elseif path == "/api/folio/sync" then
        local ok = sync_folio_bg()
        send_http(client, "200 OK", "application/json", json.encode({ synced = ok, at = os.date("%H:%M") }))
    elseif path == "/api/alarm/snooze" then
        stop_chime()
        ringing_alarm = nil
        snooze_until = os.time() + 300
        schedule_next_rtcwake()
        send_http(client, "200 OK", "application/json", '{"ok":true,"snoozeMins":5}')
    elseif path == "/api/alarm/dismiss" then
        stop_chime()
        ringing_alarm = nil
        snooze_until = nil
        schedule_next_rtcwake()
        send_http(client, "200 OK", "application/json", '{"ok":true}')
    elseif path == "/api/alarm/test" then
        ringing_alarm = { hour = tonumber(os.date("%H")), min = tonumber(os.date("%M")), label = "Alarm Test" }
        play_chime_async()
        send_http(client, "200 OK", "application/json", json.encode({ ok = true, ringing = ringing_alarm }))
    elseif path == "/api/system/alwayson" and method == "POST" then
        local req = json.decode(body)
        if type(req) == "table" then
            state.alwaysOn = (req.alwaysOn == true)
            write_file(STATE_FILE, json.encode(state))
            apply_always_on()
        end
        send_http(client, "200 OK", "application/json", json.encode({ ok = true, alwaysOn = state.alwaysOn }))
    elseif path == "/api/system/sleep" then
        state.alwaysOn = false
        write_file(STATE_FILE, json.encode(state))
        os.execute("lipc-set-prop com.lab126.powerd preventScreenSaver 0 >/dev/null 2>&1; lipc-set-prop com.lab126.powerd -i powerButton 1 >/dev/null 2>&1 &")
        send_http(client, "200 OK", "application/json", '{"ok":true}')
    elseif path == "/api/system/rotate" and method == "POST" then
        local req = json.decode(body)
        if type(req) ~= "table" or (req.orientation ~= "L" and req.orientation ~= "P") then
            send_http(client, "400 Bad Request", "application/json", '{"ok":false,"error":"Invalid orientation"}')
            return
        end
        local target_o = (type(req) == "table" and req.orientation == "L") and "R" or "U"
        local accepted = command_ok("lipc-set-prop com.lab126.winmgr orientationLock " .. target_o .. " >/var/tmp/kp_rotate.log 2>&1")
        write_file(BASE .. "/diag_rotation.json", json.encode({ requested = req.orientation, accepted = accepted,
            nativeLog = read_file("/var/tmp/kp_rotate.log") or "", time = os.date("%H:%M:%S") }))
        -- JS saves orientation only after the viewport actually changes.
        send_http(client, accepted and "200 OK" or "503 Service Unavailable", "application/json",
            json.encode({ ok = accepted, requested = req.orientation }))
    elseif path == "/api/radio/play" and method == "POST" then
        local req = json.decode(body)
        local url = (type(req) == "table" and tostring(req.url or "")) or "https://ice2.somafm.com/groovesalad-128-mp3"
        if not url:match("^https?://") then url = "https://ice2.somafm.com/groovesalad-128-mp3" end
        os.execute("pkill -f 'kp_radio_stream' >/dev/null 2>&1 || true; pkill -f 'gst-launch-0.10.*playbin2' >/dev/null 2>&1 || true")
        os.execute("(gst-launch-0.10 -q playbin2 \"uri=" .. url:gsub('"', '') .. "\" audio-sink=\"mixersink stream-type=Music\" >/var/tmp/kp_radio.log 2>&1) &")
        send_http(client, "200 OK", "application/json", json.encode({ ok = true, playing = url }))
    elseif path == "/api/radio/stop" then
        os.execute("pkill -f 'kp_radio_stream' >/dev/null 2>&1 || true; pkill -f 'gst-launch-0.10.*playbin2' >/dev/null 2>&1 || true; lipc-set-prop com.lab126.playermgr Stop '' >/dev/null 2>&1 || true")
        send_http(client, "200 OK", "application/json", '{"ok":true,"stopped":true}')
    elseif path == "/api/system/bt" then
        os.execute("lipc-set-prop -s com.lab126.btfd BTenable 0:1 && sleep 1 && lipc-set-prop -s com.lab126.btfd BTenable 1:1 && lipc-set-prop com.lab126.pillow customDialog '{\"name\":\"bt_wizard_dialog\",\"clientParams\":{\"show\":true,\"winmgrModal\":true,\"replySrc\":\"\"}}' >/dev/null 2>&1 &")
        send_http(client, "200 OK", "application/json", '{"ok":true}')
    elseif path == "/api/artworks" then
        local list = {}
        local p = io.popen("ls -1 " .. BASE .. "/artworks/portrait 2>/dev/null")
        if p then
            for f in p:lines() do
                if f:match("%.[pPjJ][nNpP][gGeE]?[gG]?$") then
                    local nm = f:gsub("%.%w+$", ""):gsub("[_%-]+", " ")
                    table.insert(list, { file = f, name = nm })
                end
            end
            p:close()
        end
        send_http(client, "200 OK", "application/json", json.encode({ ok = true, artworks = list }))
    elseif path == "/api/netinfo" then
        local ip = "USB-Ready"
        local p = io.popen("ip -4 addr show wlan0 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | head -n 1")
        if p then
            local out = (p:read("*a") or ""):gsub("%s+$", "")
            p:close()
            if out ~= "" then ip = out end
        end
        send_http(client, "200 OK", "application/json", json.encode({ ok = true, ip = ip, port = 47840 }))
    elseif path == "/files" then
        local list_html = ""
        local p = io.popen("ls -1 /mnt/us/documents 2>/dev/null")
        if p then
            for f in p:lines() do
                if not f:match("^%.") and f ~= "Apps" then
                    list_html = list_html .. '<li><a href="/api/download?name=' .. f .. '">' .. f .. '</a></li>'
                end
            end
            p:close()
        end
        local page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SushiPad File Transfer</title>' ..
            '<style>body{font-family:Arial,sans-serif;max-width:680px;margin:24px auto;padding:0 16px;background:#f5f5f2;color:#111}h1{font-size:22px}.box{background:#fff;border:1px solid #ccc;border-radius:12px;padding:16px;margin:14px 0}button{padding:10px 18px;border-radius:8px;border:none;background:#111;color:#fff;font-weight:700;cursor:pointer}li{padding:6px 0}</style></head><body>' ..
            '<h1>SushiPad Wi-Fi File Transfer</h1>' ..
            '<div class="box"><h3>Upload Book or Artwork</h3><input type="file" id="f"/> ' ..
            '<select id="dest"><option value="books">Books (/documents)</option><option value="art">Lock Art (/artworks)</option></select> ' ..
            '<button onclick="up()">Upload</button><div id="st" style="margin-top:8px;color:#444"></div></div>' ..
            '<div class="box"><h3>Books on Kindle (tap to download)</h3><ul>' .. (list_html ~= "" and list_html or "<li>No books found</li>") .. '</ul></div>' ..
            '<script>function up(){var f=document.getElementById("f").files[0];if(!f)return;var d=document.getElementById("dest").value;document.getElementById("st").innerText="Uploading "+f.name+"...";var x=new XMLHttpRequest();x.open("POST","/api/upload?dest="+d+"&name="+encodeURIComponent(f.name),true);x.onload=function(){document.getElementById("st").innerText=x.responseText;setTimeout(function(){location.reload();},700);};x.send(f);}</script></body></html>'
        send_http(client, "200 OK", "text/html; charset=utf-8", page)
    elseif path == "/api/upload" and method == "POST" then
        local dest = (query:match("dest=([^&]+)") or "books")
        local raw_name = url_decode(query:match("name=([^&]+)") or "upload.bin")
        local clean = raw_name:gsub("[^%w%._%- ]", ""):gsub("^%.+", "")
        if clean == "" then clean = "upload.bin" end
        local target = (dest == "art") and (BASE .. "/artworks/portrait/" .. clean) or ("/mnt/us/documents/" .. clean)
        if write_file(target, body or "") then
            send_http(client, "200 OK", "text/plain", "Saved " .. clean .. " (" .. #(body or "") .. " bytes)")
        else
            send_http(client, "500 Internal Server Error", "text/plain", "Failed to save " .. clean)
        end
    elseif path == "/api/download" then
        local raw_name = url_decode(query:match("name=([^&]+)") or "")
        local clean = raw_name:gsub("%.%.", ""):gsub("[/\\]", "")
        local data = clean ~= "" and read_file("/mnt/us/documents/" .. clean) or nil
        if data then
            send_http(client, "200 OK", "application/octet-stream", data)
        else
            send_http(client, "404 Not Found", "text/plain", "File not found")
        end
    elseif path == "/api/lockscreen" and method == "POST" then
        local req = json.decode(body)
        if type(req) == "table" and req.art ~= nil then
            local clean_art = tostring(req.art):gsub("%.%.", ""):gsub("[^%w%._%- ]", "")
            state.lockScreenArt = clean_art
            if req.orientation == "L" or req.orientation == "P" then state.orientation = req.orientation end
            write_file(STATE_FILE, json.encode(state))
            local ap = update_lockscreen_ptr()
            if ap then
                os.execute("/var/tmp/kp_runtime/fbink -q -f -g 'file=" .. ap .. ",halign=CENTER,valign=CENTER' >/dev/null 2>&1 || true")
            end
        end
        send_http(client, "200 OK", "application/json", json.encode({ ok = true, lockScreenArt = state.lockScreenArt, orientation = state.orientation }))
    elseif path:match("^/app/artworks/(.+)$") or path:match("^/artworks/(.+)$") then
        local rel = url_decode(path:match("^/app/artworks/(.+)$") or path:match("^/artworks/(.+)$")):gsub("%.%.", "")
        local data = read_artwork(rel)
        if data then
            send_http(client, "200 OK", mime_type(rel), data)
        else
            send_http(client, "404 Not Found", "text/plain", "Missing artwork: " .. rel)
        end
    else
        local rel = nil
        if path == "/" or path == "/app" or path == "/app/" then
            rel = "index.html"
        elseif path:match("^/app/(.+)$") then
            rel = url_decode(path:match("^/app/(.+)$")):gsub("%.%.", "")
        elseif path:match("^/([%w%._/%-]+)$") then
            rel = url_decode(path:sub(2)):gsub("%.%.", "")
        end
        if rel then
            local data = read_file(RAM_APP_DIR .. "/" .. rel) or read_file(APP_DIR .. "/" .. rel)
            if data then
                send_http(client, "200 OK", mime_type(rel), data)
                return
            end
        end
        send_http(client, "404 Not Found", "text/plain", "Not found: " .. path)
    end
end

local server = assert(socket.bind("0.0.0.0", 47840))
server:settimeout(0.5)
local beacon_udp = socket.udp()
if beacon_udp then
    pcall(function() beacon_udp:setoption("broadcast", true) end)
    pcall(function() beacon_udp:settimeout(0) end)
end
local last_beacon = 0
schedule_next_rtcwake()
apply_always_on()
update_lockscreen_ptr()
pcall(sync_folio_bg)

while true do
    local client = server:accept()
    if client then
        pcall(handle_request, client)
        client:close()
    end

    if first_ui_capture_at and socket.gettime() >= first_ui_capture_at then
        first_ui_capture_at = nil
        pcall(capture_ui_and_refresh)
    end
    if control and control.tick then pcall(control.tick) end

    local now = os.date("*t")
    local now_sec = os.time(now)
    if ring_deadline and now_sec >= ring_deadline then
        stop_chime()
        ringing_alarm = nil
    end
    local key = string.format("%04d%02d%02d-%02d%02d", now.year, now.month, now.day, now.hour, now.min)

    if snooze_until and now_sec >= snooze_until then
        snooze_until = nil
        ringing_alarm = { hour = now.hour, min = now.min, label = "Snoozed Alarm" }
        wake_and_foreground()
        play_chime_async()
    elseif key ~= last_alarm_key and type(state.alarms) == "table" then
        for _, a in ipairs(state.alarms) do
            if a.on and tonumber(a.hour) == now.hour and tonumber(a.min) == now.min then
                last_alarm_key = key
                ringing_alarm = { hour = a.hour, min = a.min, label = a.label or "Alarm" }
                wake_and_foreground()
                play_chime_async()
                break
            end
        end
    end

    if beacon_udp and now_sec - last_beacon >= 2 then
        last_beacon = now_sec
        pcall(function() beacon_udp:sendto("SUSHIPAD:47840", "255.255.255.255", 47841) end)
    end

    if now_sec - last_folio_sync >= 60 then
        last_folio_sync = now_sec
        pcall(sync_folio_bg)
        local ota_ok, updated = pcall(sync_ota_bg)
        if ota_ok and updated then os.exit(0) end
    end

    if now_sec - last_keepalive >= 30 then
        last_keepalive = now_sec
        if state.alwaysOn == true then
            os.execute("lipc-set-prop com.lab126.powerd preventScreenSaver 1 >/dev/null 2>&1 &")
        end
    end

    if now_sec - last_ver_check >= 3 then
        last_ver_check = now_sec
        local disk_ver = (read_file(APP_DIR .. "/BUILD_VERSION.txt") or ""):gsub("%s+$", "")
        if disk_ver ~= "" and disk_ver ~= running_ver then
            os.execute("sh /mnt/us/documents/Apps/SushiPad.sh >/var/tmp/kp_hotreload.log 2>&1 &")
            os.exit(0)
        end
    end
end
