-- PW5 controls through existing powerd properties and this app's X11 window only.
--
-- Reading full screen: on FW 5.18 the clock/battery bar is drawn by the KPP chrome
-- "statusbar" upstart job, so renaming our window title alone never hides it.
-- Full screen now (1) renames the title as before, (2) stops the statusbar job,
-- (3) asks the WM to give our window the whole screen, then (4) re-reads the real
-- window geometry. statusBarHidden is reported true only when the window really
-- covers the screen. If it does not, everything is put back and the reason is kept.
-- Every attempt is logged to /mnt/us/kindlepad/diag_chrome.log for USB diagnosis.
return function(read_file)
    local verified, warmth_supported = false, false
    local mode = false        -- full screen requested and attempted
    local hidden = false      -- verified: our window covers the whole screen
    local last_error = nil
    local normal_title, normal_geom, own_id, resized = nil, nil, nil, false
    local fb_dumped = false
    -- The shipped wmctrl is soft-float and cannot run on this hard-float firmware; use the
    -- LuaJIT FFI helper instead (same arguments and output format), run from RAM like the daemon.
    local XWIN_SRC, XWIN = "/mnt/us/kindlepad/xwin.lua", "/var/tmp/kp_xwin.lua"
    local wm = "/var/tmp/kp_runtime/luajit " .. XWIN
    local BAR_CONF = "/etc/upstart/statusbar.conf"
    local MARK = "/var/tmp/kp_statusbar_stopped"
    local LOG = "/mnt/us/kindlepad/diag_chrome.log"

    local function quote(s) return "'"..tostring(s):gsub("'","'\\''").."'" end
    local function output(cmd)
        local p=io.popen(cmd.." 2>/dev/null");if not p then return "" end
        local s=p:read("*a") or "";p:close();return (s:gsub("%s+$",""))
    end
    local function execute(cmd) local r=os.execute(cmd.." >/dev/null 2>&1");return r==0 or r==true end
    local function pause(us) execute("usleep "..us.." || sleep 1") end

    local function log(msg)
        local old=read_file(LOG) or ""
        if #old>48000 then old=old:sub(-24000) end
        local f=io.open(LOG,"wb");if not f then return end
        f:write(old,os.date("!%Y-%m-%dT%H:%M:%SZ")," ",msg,"\n");f:close()
    end

    -- wmctrl -l -G: "0xID desk x y w h host title"
    local function windows()
        local list={}
        for line in output("DISPLAY=:0 "..wm.." -l -G"):gmatch("[^\n]+") do
            local id,x,y,w,h,title=line:match("^(0x%x+)%s+%-?%d+%s+(%-?%d+)%s+(%-?%d+)%s+(%d+)%s+(%d+)%s+%S+%s+(.*)$")
            if id then list[#list+1]={id=id,x=tonumber(x),y=tonumber(y),w=tonumber(w),h=tonumber(h),title=title} end
        end
        return list
    end
    local function own_window(list)
        for _,win in ipairs(list or windows()) do
            if win.title:find("ID:com.sushionaroll.kindlepad",1,true) then return win end
        end
    end
    local function screen(list)
        local w,h=output("DISPLAY=:0 "..wm.." -d"):match("DG:%s*(%d+)x(%d+)")
        if w then return tonumber(w),tonumber(h) end
        local sw,sh=0,0
        for _,win in ipairs(list) do sw=math.max(sw,win.x+win.w);sh=math.max(sh,win.y+win.h) end
        return sw,sh
    end
    local function covers(win,sw,sh)
        return win and sw>0 and sh>0 and win.x<=0 and win.y<=0 and win.w>=sw-2 and win.h>=sh-2
    end
    local function geom(win) return win and string.format("%d,%d %dx%d",win.x,win.y,win.w,win.h) or "none" end
    local function dump(list)
        local out={}
        for _,win in ipairs(list) do out[#out+1]="  "..win.id.." "..geom(win).." "..win.title end
        return table.concat(out,"\n")
    end

    local function bar_job() return read_file(BAR_CONF)~=nil end
    local function bar_status() return bar_job() and output("status statusbar") or "no statusbar job" end
    local function start_bar()
        if read_file(MARK) then
            local ok=execute("start statusbar")
            os.remove(MARK)
            log("statusbar start: "..(ok and "ok" or "failed").." ("..bar_status()..")")
        end
    end
    local function stop_bar()
        if not bar_job() or not bar_status():find("start/running",1,true) then return false end
        local f=io.open(MARK,"wb");if f then f:write("1");f:close() end
        local ok=execute("stop statusbar")
        log("statusbar stop: "..(ok and "ok" or "failed").." ("..bar_status()..")")
        return ok
    end

    local function set_title(id,title)
        return execute("DISPLAY=:0 "..wm.." -i -r "..id.." -T "..quote(title))
    end
    local function with_pc(title,pc)
        local new=title:gsub("_PC:[^_]+","_PC:"..pc)
        if new==title and not title:find("_PC:",1,true) then new=title:gsub("_ID:","_PC:"..pc.."_ID:") end
        return new
    end

    local function restore()
        if own_id and normal_title then
            local list=windows()
            local me=own_window(list)
            if me and me.id==own_id then
                if me.title~=normal_title then set_title(own_id,normal_title) end
                if resized and normal_geom then
                    execute("DISPLAY=:0 "..wm.." -i -r "..own_id.." -e "..string.format("0,%d,%d,%d,%d",normal_geom.x,normal_geom.y,normal_geom.w,normal_geom.h))
                end
            end
        end
        resized=false
        start_bar()
    end

    local function enter()
        local list=windows()
        local me=own_window(list)
        if not me then
            last_error="SushiPad application window could not be found"
            local raw=output("DISPLAY=:0 "..wm.." -l -G 2>&1; echo rc=$?")
            log("enter: "..last_error.." ("..#list.." windows listed)\n  raw: "..raw:sub(1,1500):gsub("\n","\n  raw: "))
            return false,last_error
        end
        local sw,sh=screen(list)
        own_id=me.id;normal_title=me.title;normal_geom={x=me.x,y=me.y,w=me.w,h=me.h};resized=false
        log("enter: screen "..sw.."x"..sh.." own "..geom(me).." bar: "..bar_status().."\n"..dump(list))
        mode=true

        set_title(me.id,with_pc(me.title,"N"))
        stop_bar()
        pause(400000)
        list=windows();me=own_window(list)
        if me and not covers(me,sw,sh) then
            resized=true
            execute("DISPLAY=:0 "..wm.." -i -r "..me.id.." -e "..string.format("0,0,0,%d,%d",sw,sh))
            pause(400000)
            list=windows();me=own_window(list)
        end

        if covers(me,sw,sh) then
            hidden=true;last_error=nil
            log("enter: OK, window "..geom(me))
            if not fb_dumped then
                -- One screen dump per daemon run, so a USB check can confirm no bar is drawn over us.
                fb_dumped=true
                local meta={}
                for _,name in ipairs({"virtual_size","bits_per_pixel","stride","rotate"}) do
                    meta[#meta+1]=name.."="..(read_file("/sys/class/graphics/fb0/"..name) or "?"):gsub("%s+$","")
                end
                log("framebuffer dump -> diag_chrome_fb.raw ("..table.concat(meta," ")..")")
                os.execute("(usleep 1500000; dd if=/dev/fb0 of=/mnt/us/kindlepad/diag_chrome_fb.raw bs=1024 count=8192) >/dev/null 2>&1 &")
            end
            return true
        end
        hidden=false
        last_error="Kindle kept its top bar (window "..geom(me).." on "..sw.."x"..sh..")"
        log("enter: FAILED, "..last_error..", rolling back\n"..dump(list))
        restore()
        return false,last_error
    end

    local function leave()
        restore()
        mode=false;hidden=false
        log("leave: restored, bar: "..bar_status())
        return true
    end

    local function chrome(want)
        if want==mode then
            if want and not hidden then return false,last_error or "Kindle kept its top bar" end
            return true
        end
        if want then return enter() end
        return leave()
    end

    local function probe()
        if verified then return end
        verified=true
        local current=tonumber((output("lipc-get-prop com.lab126.powerd currentAmberLevel")))
        if current and current>=0 and current<=24 and read_file("/sys/class/backlight/fp9966-bl0/brightness") then
            -- No-op write and native readback verify the supported property without changing warmth.
            warmth_supported=execute("lipc-set-prop -i com.lab126.powerd currentAmberLevel "..math.floor(current)) and tonumber((output("lipc-get-prop com.lab126.powerd currentAmberLevel")))==current
        end
    end
    local function warmth(value)
        probe()
        if not warmth_supported then return false,"Native warmth control is unavailable" end
        if type(value)~="number" or value<0 or value>24 then return false,"Warmth must be 0–24" end
        value=math.floor(value)
        if not execute("lipc-set-prop -i com.lab126.powerd currentAmberLevel "..value) then return false,"Native warmth write failed" end
        local actual=tonumber((output("lipc-get-prop com.lab126.powerd currentAmberLevel")))
        return actual==value,actual or "Native warmth readback failed"
    end

    -- A previous daemon may have died with the bar stopped: bring it back on load.
    start_bar()
    execute("cp -f "..XWIN_SRC.." "..XWIN)

    return {chrome=chrome,warmth=warmth,capabilities=function()
        probe()
        return {warmth=warmth_supported,warmthMax=24,physicalAutoRotate=false,
            rotationReason="Paperwhite 5 has no supported physical auto-rotation sensor; use Portrait or Landscape",
            fullscreenWindowControl=read_file(XWIN)~=nil,statusBarHidden=hidden,statusBarError=last_error}
    end}
end
