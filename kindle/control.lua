-- Coordinated Layout / Reading protocol. Commands are ephemeral and session bound.
return function(env)
    local json, socket, state = env.json, env.socket, env.state
    local epoch = tostring(os.time()) .. "-" .. tostring(math.random(100000,999999))
    local ui, ui_at, phone_at = nil, 0, 0
    local commands, order, rendered = {}, {}, nil
    local supported = { bento5=5, focus4=4, writer=4, hero3=3, bedside=3, min2=2, poster1=1, kindle=5 }
    local cards = { book=true, folio=true, calendar=true, weather=true, alarm=true }
    local native = env.native
    local function canonical(v)
        if type(v) ~= "table" then return json.encode(v) end
        local out, keys = {}, {}
        for key in pairs(v) do keys[#keys+1]=key end
        table.sort(keys,function(a,b)return tostring(a)<tostring(b) end)
        for _,key in ipairs(keys) do out[#out+1]=json.encode(tostring(key))..":"..canonical(v[key]) end
        return "{"..table.concat(out,",").."}"
    end
    local function save()
        local encoded=json.encode(state)
        local tmp=env.state_file..".control-next"
        if not env.write(tmp,encoded) or env.read(tmp)~=encoded or not os.rename(tmp,env.state_file) then
            return false
        end
        env.bump()
        return true
    end
    local function validate(schema)
        if type(schema)~="table" or not supported[schema.preset] then return "Unsupported preset; choose a supported Kindle layout" end
        if schema.preset=="kindle" then return nil end
        if type(schema.slots)~="table" or #schema.slots~=supported[schema.preset] then return "Layout slot count does not match preset" end
        local seen={}
        for _,card in ipairs(schema.slots) do
            if not cards[card] then return "Unsupported Kindle card: "..tostring(card) end
            if seen[card] then return "Each Kindle card can appear only once" end
            if state.widgets and state.widgets[card]==false then return "Enable the "..card.." widget on Kindle first" end
            seen[card]=true
        end
        for key,values in pairs({barPos={bottom=true,top=true},radius={sharp=true,apple=true,pill=true},border={hairline=true,crisp=true,bold=true},gap={tight=true,balanced=true,airy=true},theme={paper=true,white=true,warm=true,contrast=true,dark=true}}) do
            if schema[key]~=nil and not values[schema[key]] then return "Invalid layout "..key end
        end
        return nil
    end
    local function commit(req,source)
        local err=validate(req.schema)
        if err then return 422,{error=err} end
        if type(req.revision)~="string" or not req.revision:match("^[%w%-_]+$") or #req.revision>100 then return 400,{error="Invalid layout revision"} end
        local old_schema,old_commit=state.layoutSchema,state.layoutCommit
        state.layoutSchema=req.schema
        state.layoutCommit={revision=req.revision,source=source,requestedAt=os.time(),showHome=req.showHome==true}
        if not save() then state.layoutSchema=old_schema;state.layoutCommit=old_commit;return 503,{error="Kindle storage unavailable; layout was not saved"} end
        rendered=nil
        return 202,{persisted=true,revision=req.revision,status="waiting_for_render"}
    end
    local function cleanup()
        local now=socket.gettime()
        for _,id in ipairs(order) do
            local cmd=commands[id]
            if (cmd.status=="queued" and now>cmd.expires) or (cmd.status=="dispatched" and now>cmd.expires+6) then cmd.status="expired";cmd.error="Command expired; tap again while Kindle is awake" end
        end
        if native and (not ui or socket.gettime()-ui_at>10 or ui.view~="reader") then native.chrome(false) end
    end
    local function status()
        cleanup()
        local caps=native and native.capabilities() or {}
        caps.presets=supported;caps.cards={"book","folio","calendar","weather","alarm"}
        caps.protocol=2;caps.autoScroll="screen-steps";caps.autoScrollModes=true;caps.fontSizeMax=72;caps.remoteBookmark=true;caps.physicalAutoRotate=false
        local layout={schema=state.layoutSchema,revision=state.layoutCommit and state.layoutCommit.revision or "legacy",persisted=true,rendered=rendered}
        return {protocol=2,id=env.id(),epoch=epoch,capabilities=caps,layout=layout,reader=ui or json.null,
            readerFresh=ui and socket.gettime()-ui_at<5 or false,serverTime=os.time()}
    end
    local function paired(req)
        return type(req)=="table" and req.deviceId==env.id() and req.epoch==epoch
    end
    local appearance={ fontSize={22,72},lineHeight={1.2,2},marginPx={12,96},readerWidth={28,65} }
    local choices={ fontFamily={serif=true,sans=true,mono=true,dyslexic=true},textAlign={left=true,justify=true},readerTheme={paper=true,dark=true} }
    local function command_error(req)
        if not ui or ui.view~="reader" or socket.gettime()-ui_at>5 then return "Open the book on the awake Kindle first" end
        if req.session~=ui.session or req.book~=ui.book then return "Reading session changed; refresh before sending a command" end
        if req.action=="appearance" then
            if type(req.value)~="table" then return "Invalid reading appearance" end
            for k,v in pairs(req.value) do
                if appearance[k] then if type(v)~="number" or v<appearance[k][1] or v>appearance[k][2] then return "Reading value out of range: "..k end
                elseif choices[k] then if not choices[k][v] then return "Invalid reading value: "..k end
                elseif k=="readerFull" or k=="readerTexture" or k=="bionicMode" then if type(v)~="boolean" then return "Invalid reading toggle" end
                else return "Unsupported reading setting" end
            end
        elseif req.action=="orientation" then if req.value~="P" and req.value~="L" then return "PW5 uses manual portrait or landscape; physical Auto is unsupported" end
        elseif req.action=="auto-mode" then if req.value~="line" and req.value~="page" then return "Choose Line or Page" end
        elseif req.action=="speed" then if type(req.value)~="number" or req.value<60 or req.value>600 then return "Choose 60–600 words per minute" end
        elseif req.action=="jump" then if type(req.value)~="number" or req.value<0 or req.value>100 then return "Choose 0–100 percent" end
        elseif req.action=="chapter" then if type(req.value)~="number" or not ui.chapters or not ui.chapters[req.value+1] then return "Chapter is unavailable in this book" end
        elseif req.action=="recent" then if type(req.value)~="number" or not ui.recent or not ui.recent[req.value+1] then return "Recent location is unavailable" end
        elseif req.action=="warmth" then
            if not native or not native.capabilities().warmth then return "Native warmth control is not verified on this device" end
            if type(req.value)~="number" or req.value<0 or req.value>24 then return "Choose warmth 0–24" end
        elseif req.action~="next" and req.action~="prev" and req.action~="return" and req.action~="bookmark" and req.action~="auto-start" and req.action~="auto-pause" and req.action~="auto-stop" then return "Unsupported reading command" end
        return nil
    end
    local function handle(method,path,query,body)
        local req=body and body~="" and json.decode(body) or {}
        if path=="/api/control/status" and method=="GET" then return 200,status() end
        if path=="/api/control/phone" and method=="POST" then
            if not paired(req) then return 409,{error="Connection identity changed; reconnect to this Kindle"} end
            phone_at=socket.gettime();return 200,status()
        end
        if path=="/api/layout" and method=="POST" then
            if not paired(req) then return 409,{error="Reconnect to the linked Kindle before pushing"} end
            return commit(req,"phone")
        end
        if path=="/api/reading/command" and method=="POST" then
            if not paired(req) then return 409,{error="Reconnect before sending live controls"} end
            if type(req.commandId)~="string" or not req.commandId:match("^[%w%-_]+$") or #req.commandId>100 then return 400,{error="Invalid command ID"} end
            if commands[req.commandId] then return 200,commands[req.commandId] end
            local err=command_error(req);if err then return 409,{error=err} end
            cleanup()
            for _,id in ipairs(order) do if commands[id].status=="queued" or commands[id].status=="dispatched" then return 409,{error="Wait for the previous reading change to apply"} end end
            local cmd={id=req.commandId,action=req.action,value=req.value,session=req.session,book=req.book,status="queued",expires=socket.gettime()+3}
            commands[cmd.id]=cmd;order[#order+1]=cmd.id;phone_at=socket.gettime()
            if #order>32 then commands[table.remove(order,1)]=nil end
            return 202,{id=cmd.id,status="queued"}
        end
        if path=="/api/reading/result" and method=="GET" then
            cleanup();local id=(query or ""):match("id=([%w%-_]+)")
            return 200,(id and commands[id]) or {status="unknown",error="Command is no longer available"}
        end
        if path=="/api/control/native" and method=="POST" then
            if type(req)~="table" or req.epoch~=epoch or type(req.reader)~="table" then return 409,{error="Refresh control session"} end
            ui=req.reader;ui_at=socket.gettime()
            if req.layout and state.layoutCommit and req.layout.revision==state.layoutCommit.revision and canonical(req.layout.schema)==canonical(state.layoutSchema) then
                rendered={revision=req.layout.revision,status=req.layout.rendered and "applied" or "not_rendered",reason=req.layout.reason,orientation=req.layout.orientation,at=os.time()}
            end
            if req.ack and commands[req.ack.id] then
                local cmd=commands[req.ack.id]
                if cmd.status=="dispatched" and cmd.session==ui.session and cmd.book==ui.book and socket.gettime()<=cmd.expires+6 then
                    cmd.status=req.ack.ok and "applied" or "failed";cmd.error=req.ack.error;cmd.actual=ui
                end
            end
            cleanup()
            local deliver=nil
            for _,id in ipairs(order) do
                local cmd=commands[id]
                if cmd.status=="queued" and cmd.session==ui.session and cmd.book==ui.book and ui.view=="reader" then
                    cmd.status="dispatched";deliver=cmd;break
                end
            end
            local ncaps=native and native.capabilities() or {}
            return 200,{epoch=epoch,layoutSchema=state.layoutSchema,layoutCommit=state.layoutCommit,command=deliver or json.null,phoneFresh=socket.gettime()-phone_at<6,statusBarHidden=ncaps.statusBarHidden==true,statusBarError=ncaps.statusBarError or json.null}
        end
        if path=="/api/reading/chrome" and method=="POST" then
            if req.epoch~=epoch then return 409,{error="Refresh control session"} end
            local ok,err=native.chrome(req.full==true)
            return ok and 200 or 503,{ok=ok,error=err}
        end
        if path=="/api/reading/warmth" and method=="POST" then
            if req.epoch~=epoch then return 409,{error="Refresh control session"} end
            local ok,value=native.warmth(req.value)
            return ok and 200 or 503,{ok=ok,value=value,error=not ok and value or nil}
        end
        return 404,{error="Unknown control endpoint"}
    end
    return {handle=handle,tick=cleanup,canonical=canonical,
        filter=function(incoming)
            incoming.layoutCommit=nil
            if not incoming.layoutSchema or not state.layoutCommit then return end
            if canonical(incoming.layoutSchema)~=canonical(state.layoutSchema) then
                if incoming._layoutBase==state.layoutCommit.revision and incoming._layoutIntent==true then
                    local code,result=commit({schema=incoming.layoutSchema,revision="kindle-"..os.time().."-"..math.random(10000),showHome=false},"kindle")
                    if code~=202 then incoming.layoutSchema=nil end
                else incoming.layoutSchema=nil end
            end
            incoming._layoutBase=nil;incoming._layoutIntent=nil
        end}
end
