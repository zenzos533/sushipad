-- PW5 controls through existing powerd properties and this app's X11 window only.
return function(read_file)
    local verified, warmth_supported, fullscreen, normal_title, own_id = false, false, false, nil, nil
    local wm="/var/tmp/kp_runtime/wmctrl"
    local function quote(s) return "'"..tostring(s):gsub("'","'\\''").."'" end
    local function output(cmd)
        local p=io.popen(cmd.." 2>/dev/null");if not p then return "" end
        local s=p:read("*a") or "";p:close();return (s:gsub("%s+$",""))
    end
    local function execute(cmd) local r=os.execute(cmd.." >/dev/null 2>&1");return r==0 or r==true end
    local function own_window()
        for line in output("DISPLAY=:0 "..wm.." -l"):gmatch("[^\n]+") do
            local id,title=line:match("^(0x%x+)%s+%-?%d+%s+%S+%s+(.+)$")
            if id and title:find("ID:com.sushionaroll.kindlepad",1,true) then return id,title end
        end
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
    local function chrome(want)
        if want==fullscreen then return true end
        local id,title=own_window()
        if not id then return false,"SushiPad application window could not be found" end
        if want then normal_title=title;own_id=id end
        local pc=want and "N" or ((normal_title or ""):match("_PC:([^_]+)") or "T")
        local new=title:gsub("_PC:[^_]+","_PC:"..pc)
        if new==title and not title:find("_PC:",1,true) then new=title:gsub("_ID:","_PC:"..pc.."_ID:") end
        if not execute("DISPLAY=:0 "..wm.." -i -r "..id.." -T "..quote(new)) then return false,"Window manager rejected the reading chrome change" end
        local check_id,check=own_window()
        if check_id~=id or not check:find("_PC:"..pc,1,true) then return false,"Reading chrome change was not confirmed" end
        fullscreen=want
        return true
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
    return {chrome=chrome,warmth=warmth,capabilities=function()
        probe()
        return {warmth=warmth_supported,warmthMax=24,physicalAutoRotate=false,
            rotationReason="Paperwhite 5 has no supported physical auto-rotation sensor; use Portrait or Landscape",
            fullscreenWindowControl=read_file(wm)~=nil,statusBarHidden=fullscreen}
    end}
end
