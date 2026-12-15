-- xwin.lua: the few wmctrl features SushiPad needs, in LuaJIT FFI over the Kindle's own libX11.
-- Replaces the shipped soft-float wmctrl, which cannot run on hard-float firmware (5.16.3+).
-- Usage (same output formats as wmctrl):
--   luajit xwin.lua -l -G                       list client windows: id desk x y w h host title
--   luajit xwin.lua -d                          desktop geometry line with "DG: WxH"
--   luajit xwin.lua -i -r <id> -T <title>       set WM_NAME and _NET_WM_NAME
--   luajit xwin.lua -i -r <id> -e g,x,y,w,h     move/resize (EWMH request, then direct request)
-- Runs as a separate process so an X or FFI fault can never take the SushiPad daemon down.
local ffi = require("ffi")
ffi.cdef[[
typedef unsigned long XID;
typedef XID Window;
typedef unsigned long Atom;
typedef int Bool;
typedef int Status;
typedef struct _XDisplay Display;
typedef struct {
    int type; unsigned long serial; Bool send_event; Display *display;
    Window window; Atom message_type; int format; long l[5];
} XClientMessageEvent;
typedef union { int type; XClientMessageEvent xclient; long pad[24]; } XEvent;
typedef int (*XErrorHandler)(Display *, void *);
Display *XOpenDisplay(const char *);
int XCloseDisplay(Display *);
int XDefaultScreen(Display *);
Window XRootWindow(Display *, int);
int XDisplayWidth(Display *, int);
int XDisplayHeight(Display *, int);
Atom XInternAtom(Display *, const char *, Bool);
int XGetWindowProperty(Display *, Window, Atom, long, long, Bool, Atom, Atom *, int *,
    unsigned long *, unsigned long *, unsigned char **);
int XFree(void *);
Status XGetGeometry(Display *, Window, Window *, int *, int *, unsigned int *, unsigned int *,
    unsigned int *, unsigned int *);
Bool XTranslateCoordinates(Display *, Window, Window, int, int, int *, int *, Window *);
Status XQueryTree(Display *, Window, Window *, Window *, Window **, unsigned int *);
int XChangeProperty(Display *, Window, Atom, Atom, int, int, const char *, int);
Status XSendEvent(Display *, Window, Bool, long, XEvent *);
int XMoveResizeWindow(Display *, Window, int, int, unsigned int, unsigned int);
int XSync(Display *, Bool);
XErrorHandler XSetErrorHandler(XErrorHandler);
]]

local function die(msg) io.stderr:write("xwin: ", msg, "\n"); os.exit(1) end

local ok, X = pcall(ffi.load, "libX11.so.6")
if not ok then die("cannot load libX11.so.6: " .. tostring(X)) end

-- Windows can vanish mid-scan; ignore X errors instead of letting Xlib exit the process.
local x_errors = 0
local on_error = ffi.cast("XErrorHandler", function() x_errors = x_errors + 1; return 0 end)
X.XSetErrorHandler(on_error)

local dpy = X.XOpenDisplay(nil)
if dpy == nil then die("cannot open display " .. tostring(os.getenv("DISPLAY"))) end
local scr = X.XDefaultScreen(dpy)
local root = X.XRootWindow(dpy, scr)

local XA_WINDOW, XA_STRING, AnyPropertyType = 33, 31, 0
local function atom(name) return X.XInternAtom(dpy, name, 0) end

local function get_prop(win, prop, ptype)
    local at, af = ffi.new("Atom[1]"), ffi.new("int[1]")
    local n, after, data = ffi.new("unsigned long[1]"), ffi.new("unsigned long[1]"), ffi.new("unsigned char*[1]")
    if X.XGetWindowProperty(dpy, win, prop, 0, 4096, 0, ptype, at, af, n, after, data) ~= 0 or data[0] == nil then
        return nil
    end
    return data[0], tonumber(n[0]), af[0]
end

local function title_of(win)
    for _, p in ipairs({ { "_NET_WM_NAME", atom("UTF8_STRING") }, { "WM_NAME", XA_STRING } }) do
        local data, n, fmt = get_prop(win, atom(p[1]), AnyPropertyType)
        if data then
            local s = (fmt == 8 and n > 0) and ffi.string(data, n) or nil
            X.XFree(data)
            if s and s ~= "" then return (s:gsub("[%c]", " ")) end
        end
    end
end

local function geometry(win)
    local r, x, y = ffi.new("Window[1]"), ffi.new("int[1]"), ffi.new("int[1]")
    local w, h, bw, d = ffi.new("unsigned int[1]"), ffi.new("unsigned int[1]"), ffi.new("unsigned int[1]"), ffi.new("unsigned int[1]")
    if X.XGetGeometry(dpy, win, r, x, y, w, h, bw, d) == 0 then return nil end
    local ax, ay, child = ffi.new("int[1]"), ffi.new("int[1]"), ffi.new("Window[1]")
    if X.XTranslateCoordinates(dpy, win, root, 0, 0, ax, ay, child) == 0 then ax[0], ay[0] = x[0], y[0] end
    return ax[0], ay[0], tonumber(w[0]), tonumber(h[0])
end

local function children(win)
    local r, p, kids, n = ffi.new("Window[1]"), ffi.new("Window[1]"), ffi.new("Window*[1]"), ffi.new("unsigned int[1]")
    local out = {}
    if X.XQueryTree(dpy, win, r, p, kids, n) ~= 0 and kids[0] ~= nil then
        for i = 0, tonumber(n[0]) - 1 do out[#out + 1] = kids[0][i] end
        X.XFree(kids[0])
    end
    return out
end

local function client_windows()
    local list = {}
    local data, n = get_prop(root, atom("_NET_CLIENT_LIST"), XA_WINDOW)
    if data then
        local ids = ffi.cast("Window *", data)
        for i = 0, n - 1 do list[#list + 1] = ids[i] end
        X.XFree(data)
    end
    if #list > 0 then return list, "ewmh" end
    -- No EWMH list: walk two levels (WM frames, then clients) and keep named windows.
    for _, top in ipairs(children(root)) do
        if title_of(top) then list[#list + 1] = top
        else for _, sub in ipairs(children(top)) do if title_of(sub) then list[#list + 1] = sub end end end
    end
    return list, "tree"
end

local function parse_id(s)
    local id = s and tonumber(s:match("^0x(%x+)$") or "", 16)
    if not id then die("bad window id " .. tostring(s)) end
    return ffi.cast("Window", id)
end

local args = { ... }
local cmd = table.concat(args, " ")

if args[1] == "-l" then
    local list, how = client_windows()
    for _, win in ipairs(list) do
        local x, y, w, h = geometry(win)
        if x then
            io.write(string.format("0x%08x %2d %d %d %d %d %s %s\n", tonumber(win), 0, x, y, w, h, "kindle", title_of(win) or "N/A"))
        end
    end
    io.stderr:write("xwin: ", #list, " windows via ", how, "\n")
elseif args[1] == "-d" then
    local w, h = X.XDisplayWidth(dpy, scr), X.XDisplayHeight(dpy, scr)
    io.write(string.format("0  * DG: %dx%d  VP: 0,0  WA: 0,0 %dx%d  N/A\n", w, h, w, h))
elseif args[1] == "-i" and args[2] == "-r" and args[4] == "-T" then
    local win, title = parse_id(args[3]), args[5] or ""
    X.XChangeProperty(dpy, win, atom("WM_NAME"), XA_STRING, 8, 0, title, #title)
    X.XChangeProperty(dpy, win, atom("_NET_WM_NAME"), atom("UTF8_STRING"), 8, 0, title, #title)
elseif args[1] == "-i" and args[2] == "-r" and args[4] == "-e" then
    local win = parse_id(args[3])
    local g, x, y, w, h = (args[5] or ""):match("^(%d+),(%-?%d+),(%-?%d+),(%d+),(%d+)$")
    if not g then die("bad geometry " .. tostring(args[5])) end
    g, x, y, w, h = tonumber(g), tonumber(x), tonumber(y), tonumber(w), tonumber(h)
    local ev = ffi.new("XEvent")
    ev.xclient.type = 33 -- ClientMessage
    ev.xclient.send_event = 1
    ev.xclient.display = dpy
    ev.xclient.window = win
    ev.xclient.message_type = atom("_NET_MOVERESIZE_WINDOW")
    ev.xclient.format = 32
    ev.xclient.l[0] = bit.bor(g, 0xF00, bit.lshift(2, 12)) -- x,y,w,h present; source: pager
    ev.xclient.l[1], ev.xclient.l[2], ev.xclient.l[3], ev.xclient.l[4] = x, y, w, h
    X.XSendEvent(dpy, root, 0, bit.bor(0x80000, 0x100000), ev) -- SubstructureNotify|Redirect
    X.XSync(dpy, 0)
    X.XMoveResizeWindow(dpy, win, x, y, w, h)
else
    die("unsupported arguments: " .. cmd)
end

X.XSync(dpy, 0)
X.XCloseDisplay(dpy)
if x_errors > 0 then io.stderr:write("xwin: ", x_errors, " X errors ignored\n") end
os.exit(0)
