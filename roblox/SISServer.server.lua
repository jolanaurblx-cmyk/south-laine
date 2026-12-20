--[[
  South Laine Middle School - SIS Portal connection (SERVER)
  Put this Script in ServerScriptService. Put SISClient.client.lua in
  StarterPlayer > StarterPlayerScripts. (These replace the older Assignments scripts.)

  What it does
  - Classroom check-in: parts tagged "SISClassroom" get a "Check In" prompt.
    Give each one a string attribute named Course with the exact course name,
    for example Pre-Algebra or English Language Arts (7th).
  - Advising kiosk: parts tagged "SISAdvisingKiosk" get a "Request Advising" prompt.
  - Enrollment: players who aren't students can enroll from the My SIS panel, or at
    parts tagged "SISEnrollKiosk" (an "Enroll" prompt).
  - News board: parts tagged "SISNewsBoard" show the latest SIS Portal announcements.
  - Student panel (button or J): classes, grades, assignments and advising meetings.
  - Staff panel (button or K): staff who linked their Roblox account in the portal can
    file warnings and detentions (the Executive Director can also give suspensions).

  Setup (full steps are in the README, "Roblox game connection")
  1. In Vercel, add SIS_GAME_KEY: a long random password (at least 24 characters). Redeploy.
  2. Creator Hub > your experience > Secrets > Create Secret:
       Name: SIS_GAME_KEY   Secret: the same value   Domain: your site, e.g. south-laine.vercel.app
  3. In Studio: Game Settings > Security > turn on "Allow HTTP Requests".
  4. Change API_URL below to your site's address.
  5. Tag parts with the Tag Editor (View > Tag Editor) as described above.
  Secrets only work in live servers and Team Test, not in a local Play test.
]]

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")
local TextService = game:GetService("TextService")

local API_URL = "https://YOUR-SITE.vercel.app/api/game"
local CACHE_SECONDS = 60
local NEWS_REFRESH_SECONDS = 300

-- Must match the portal's lists (lib/advising.js)
local TOPICS = { "Course selection or schedule change", "Grades or progress check", "Academic concern", "Planning for next year", "Other" }
local TIMES = { "Monday, before session", "Tuesday, before session", "Wednesday, before session", "Thursday, before session", "After any session", "Any time" }
local PLACES = { "In-game advising office", "Discord voice call", "Either" }

---------------------------------------------------------------------------
-- Remotes
---------------------------------------------------------------------------
local folder = ReplicatedStorage:FindFirstChild("SIS") or Instance.new("Folder")
folder.Name = "SIS"
folder.Parent = ReplicatedStorage

local function remote(className, name)
	local r = folder:FindFirstChild(name)
	if not r then
		r = Instance.new(className)
		r.Name = name
		r.Parent = folder
	end
	return r
end

local GetData = remote("RemoteFunction", "GetData") -- client asks for its panel data
local SubmitAdvising = remote("RemoteFunction", "SubmitAdvising")
local FileReferral = remote("RemoteFunction", "FileReferral")
local Notify = remote("RemoteEvent", "Notify") -- server -> client: { text, ok }
local OpenAdvising = remote("RemoteEvent", "OpenAdvising") -- server -> client: lists for the form
local SubmitEnroll = remote("RemoteFunction", "SubmitEnroll")
local OpenEnroll = remote("RemoteEvent", "OpenEnroll") -- server -> client: open the enrollment form

---------------------------------------------------------------------------
-- Talking to the SIS Portal
---------------------------------------------------------------------------
local function request(method, action, query, body)
	local okSecret, secret = pcall(function()
		return HttpService:GetSecret("SIS_GAME_KEY")
	end)
	if not okSecret then
		return { ok = false, message = "The SIS game key isn't set up yet. (Secrets only work in live servers and Team Test.)" }
	end
	local url = API_URL .. "?a=" .. action .. (query or "")
	local okReq, res = pcall(function()
		return HttpService:RequestAsync({
			Url = url,
			Method = method,
			Headers = {
				["Authorization"] = secret:AddPrefix("Bearer "),
				["Content-Type"] = "application/json",
				["Accept"] = "application/json",
			},
			Body = body and HttpService:JSONEncode(body) or nil,
		})
	end)
	if not okReq then
		local why = tostring(res)
		warn("[SIS] Request failed: " .. why)
		local low = string.lower(why)
		local msg = "Couldn't reach the SIS Portal. Try again in a minute."
		if string.find(API_URL, "YOUR-SITE", 1, true) then
			msg = "API_URL at the top of SISServer still says YOUR-SITE. Change it to your website's address."
		elseif string.find(low, "not enabled", 1, true) then
			msg = "Turn on Allow HTTP Requests in File > Experience Settings > Security."
		elseif string.find(low, "secret", 1, true) or string.find(low, "domain", 1, true) then
			msg = "The SIS_GAME_KEY secret's Domain doesn't match API_URL. Set the Domain to your site, for example south-laine.vercel.app."
		elseif string.find(low, "dns", 1, true) or string.find(low, "resolve", 1, true) or string.find(low, "connect", 1, true) then
			msg = "Couldn't find the website at API_URL. Check the address at the top of SISServer."
		end
		return { ok = false, message = msg .. " (" .. string.sub(why, 1, 120) .. ")" }
	end
	local decoded
	pcall(function()
		decoded = HttpService:JSONDecode(res.Body)
	end)
	if type(decoded) ~= "table" then
		return { ok = false, message = "The SIS Portal sent an unexpected reply (" .. tostring(res.StatusCode) .. ")." }
	end
	if not res.Success then
		local msg = decoded.error or ("SIS Portal error " .. tostring(res.StatusCode))
		warn("[SIS] " .. msg)
		return { ok = false, message = msg }
	end
	return decoded
end

local function q(player)
	return "&userId=" .. player.UserId .. "&username=" .. HttpService:UrlEncode(player.Name)
end

-- Text players type goes through Roblox's text filter before it leaves the game.
local function filtered(player, text)
	local ok, result = pcall(function()
		return TextService:FilterStringAsync(text, player.UserId):GetNonChatStringForBroadcastAsync()
	end)
	if ok then
		return result
	end
	return nil
end

local function oneOf(value, list)
	for _, v in ipairs(list) do
		if v == value then
			return true
		end
	end
	return false
end

-- Simple per-player cooldowns so buttons can't be spammed.
local lastUse = {}
local function cooldown(player, key, seconds)
	local k = player.UserId .. ":" .. key
	local now = os.clock()
	if lastUse[k] and now - lastUse[k] < seconds then
		return false
	end
	lastUse[k] = now
	return true
end

---------------------------------------------------------------------------
-- Player data (student panel + staff permissions)
---------------------------------------------------------------------------
local cache = {} -- [userId] = { at, data }

local function loadData(player, force)
	local c = cache[player.UserId]
	if c and not force and os.clock() - c.at < CACHE_SECONDS then
		return c.data
	end
	local data = request("GET", "player", q(player))
	if data.ok then
		cache[player.UserId] = { at = os.clock(), data = data }
		local staff = data.staff
		player:SetAttribute("SISStaff", staff ~= nil and staff.canRefer == true)
		player:SetAttribute("SISCanSuspend", staff ~= nil and staff.canSuspend == true)
		-- Referral types this staff member may file, as "id=Name|id=Name"
		local types = {}
		for _, t in ipairs(staff and staff.refTypes or {}) do
			if type(t) == "table" and t.id and t.n then
				table.insert(types, t.id .. "=" .. t.n)
			end
		end
		player:SetAttribute("SISRefTypes", table.concat(types, "|"))
	end
	return data
end

GetData.OnServerInvoke = function(player, refresh)
	if refresh and not cooldown(player, "refresh", 10) then
		refresh = false
	end
	return loadData(player, refresh == true)
end

Players.PlayerAdded:Connect(function(player)
	task.wait(3)
	if not player.Parent then
		return
	end
	local data = loadData(player, true)
	if not data.ok then
		return
	end
	if data.enrolled then
		for _, m in ipairs(data.meetings or {}) do
			if m.status == "Scheduled" then
				Notify:FireClient(player, { ok = true, text = "Advising meeting: " .. m.when .. " - " .. m.where .. (m.with ~= "" and (" with " .. m.with) or "") })
			end
		end
		if (data.todo or 0) > 0 then
			Notify:FireClient(player, { ok = true, text = "You have " .. data.todo .. " assignment" .. (data.todo == 1 and "" or "s") .. " to do. Press J to see them." })
		end
	end
	if data.staff and data.staff.canRefer then
		Notify:FireClient(player, { ok = true, text = "Signed in to the SIS as " .. data.staff.position .. ". Press K for the staff panel." })
	end
end)

Players.PlayerRemoving:Connect(function(player)
	cache[player.UserId] = nil
	for k in pairs(lastUse) do
		if string.sub(k, 1, #tostring(player.UserId) + 1) == player.UserId .. ":" then
			lastUse[k] = nil
		end
	end
end)

---------------------------------------------------------------------------
-- Classroom check-in
---------------------------------------------------------------------------
local function setupClassroom(part)
	if not part:IsA("BasePart") or part:FindFirstChild("SISCheckIn") then
		return
	end
	local course = part:GetAttribute("Course")
	if type(course) ~= "string" or course == "" then
		warn("[SIS] " .. part:GetFullName() .. " is tagged SISClassroom but has no Course attribute.")
		return
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "SISCheckIn"
	prompt.ActionText = "Check In"
	prompt.ObjectText = course
	prompt.HoldDuration = 0.3
	prompt.MaxActivationDistance = 10
	prompt.RequiresLineOfSight = false
	prompt.Parent = part
	prompt.Triggered:Connect(function(player)
		if not cooldown(player, "checkin", 5) then
			return
		end
		local r = request("POST", "checkin", nil, { userId = tostring(player.UserId), username = player.Name, course = course })
		Notify:FireClient(player, { ok = r.ok == true, text = r.message or "Check-in failed." })
	end)
end

---------------------------------------------------------------------------
-- Advising kiosk
---------------------------------------------------------------------------
local function setupKiosk(part)
	if not part:IsA("BasePart") or part:FindFirstChild("SISAdvising") then
		return
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "SISAdvising"
	prompt.ActionText = "Request Advising"
	prompt.ObjectText = "Advising Office"
	prompt.HoldDuration = 0.3
	prompt.MaxActivationDistance = 10
	prompt.RequiresLineOfSight = false
	prompt.Parent = part
	prompt.Triggered:Connect(function(player)
		OpenAdvising:FireClient(player, { topics = TOPICS, times = TIMES, places = PLACES })
	end)
end

SubmitAdvising.OnServerInvoke = function(player, form)
	if type(form) ~= "table" then
		return { ok = false, message = "Something went wrong. Try again." }
	end
	if not cooldown(player, "advising", 30) then
		return { ok = false, message = "Please wait a moment before sending another request." }
	end
	local topic, preferred, place, detail = form.topic, form.preferredTime, form.place, form.detail
	if not (oneOf(topic, TOPICS) and oneOf(preferred, TIMES) and oneOf(place, PLACES)) then
		return { ok = false, message = "Pick a topic, a time and a place." }
	end
	if type(detail) ~= "string" or #detail < 3 or #detail > 600 then
		return { ok = false, message = "Tell us a little more (3 to 600 characters)." }
	end
	local clean = filtered(player, detail)
	if not clean then
		return { ok = false, message = "Couldn't check your message. Try again." }
	end
	local r = request("POST", "advising", nil, {
		userId = tostring(player.UserId), username = player.Name,
		topic = topic, detail = clean, preferredTime = preferred, place = place,
	})
	if r.ok then
		cache[player.UserId] = nil
	end
	return { ok = r.ok == true, message = r.message or "Request failed." }
end

---------------------------------------------------------------------------
-- Enrollment form (also opened from the My SIS panel)
---------------------------------------------------------------------------
local function setupEnrollKiosk(part)
	if not part:IsA("BasePart") or part:FindFirstChild("SISEnroll") then
		return
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "SISEnroll"
	prompt.ActionText = "Enroll"
	prompt.ObjectText = "Admissions Office"
	prompt.HoldDuration = 0.3
	prompt.MaxActivationDistance = 10
	prompt.RequiresLineOfSight = false
	prompt.Parent = part
	prompt.Triggered:Connect(function(player)
		OpenEnroll:FireClient(player)
	end)
end

SubmitEnroll.OnServerInvoke = function(player, form)
	if type(form) ~= "table" then
		return { ok = false, message = "Something went wrong. Try again." }
	end
	if not cooldown(player, "enroll", 20) then
		return { ok = false, message = "Please wait a moment before sending the form again." }
	end
	local character, background = form.character, form.background
	if type(character) ~= "string" or #character < 3 or #character > 40 then
		return { ok = false, message = "Give your character a name (3 to 40 characters)." }
	end
	if type(background) ~= "string" or #background < 10 or #background > 400 then
		return { ok = false, message = "Write a short character background (10 to 400 characters)." }
	end
	local cleanName, cleanBg = filtered(player, character), filtered(player, background)
	if not cleanName or not cleanBg then
		return { ok = false, message = "Couldn't check your text. Try again." }
	end
	local function strings(list, max)
		local out = {}
		if type(list) == "table" then
			for _, v in ipairs(list) do
				if type(v) == "string" and #out < max then
					table.insert(out, v)
				end
			end
		end
		return out
	end
	local r = request("POST", "enroll", nil, {
		userId = tostring(player.UserId), username = player.Name,
		character = cleanName, grade = tonumber(form.grade), elective = tostring(form.elective or ""),
		sessions = strings(form.sessions, 4), clubs = strings(form.clubs, 9), programs = strings(form.programs, 3),
		background = cleanBg, heard = tostring(form.heard or ""),
		agree1 = form.agree1 == true, agree2 = form.agree2 == true, agree3 = form.agree3 == true,
	})
	cache[player.UserId] = nil
	return { ok = r.ok == true, message = r.message or "Enrollment failed." }
end

---------------------------------------------------------------------------
-- Staff referrals
---------------------------------------------------------------------------
FileReferral.OnServerInvoke = function(player, targetUserId, action, reason)
	if not player:GetAttribute("SISStaff") then
		return { ok = false, message = "Only staff with a linked Roblox account can file referrals." }
	end
	if not cooldown(player, "referral", 10) then
		return { ok = false, message = "Please wait a few seconds between referrals." }
	end
	local target = type(targetUserId) == "number" and Players:GetPlayerByUserId(targetUserId) or nil
	if not target then
		return { ok = false, message = "That player isn't in this server." }
	end
	if target == player then
		return { ok = false, message = "You can't file a referral for yourself." }
	end
	local allowedType = false
	for entry in string.gmatch(player:GetAttribute("SISRefTypes") or "", "[^|]+") do
		if string.match(entry, "^([^=]+)=") == action then
			allowedType = true
		end
	end
	if not allowedType then
		return { ok = false, message = "Pick a referral type from the list." }
	end
	if type(reason) ~= "string" or #reason < 3 or #reason > 300 then
		return { ok = false, message = "Give a reason (3 to 300 characters)." }
	end
	local clean = filtered(player, reason)
	if not clean then
		return { ok = false, message = "Couldn't check the reason. Try again." }
	end
	local r = request("POST", "referral", nil, {
		staffUserId = tostring(player.UserId),
		studentUserId = tostring(target.UserId), studentUsername = target.Name,
		action = action, reason = clean,
	})
	if r.ok then
		Notify:FireClient(target, { ok = false, text = "You received a " .. string.lower(action) .. ": " .. clean })
		cache[target.UserId] = nil
	end
	return { ok = r.ok == true, message = r.message or "Referral failed." }
end

---------------------------------------------------------------------------
-- News board
---------------------------------------------------------------------------
local latestNews = {}

local function drawBoard(part)
	if not part:IsA("BasePart") then
		return
	end
	local gui = part:FindFirstChild("SISNews")
	if not gui then
		gui = Instance.new("SurfaceGui")
		gui.Name = "SISNews"
		gui.Face = Enum.NormalId.Front
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
		gui.PixelsPerStud = 40
		gui.Parent = part
		local bg = Instance.new("Frame")
		bg.Name = "Bg"
		bg.Size = UDim2.fromScale(1, 1)
		bg.BackgroundColor3 = Color3.fromRGB(19, 35, 63)
		bg.Parent = gui
		local pad = Instance.new("UIPadding")
		pad.PaddingTop, pad.PaddingBottom = UDim.new(0, 20), UDim.new(0, 20)
		pad.PaddingLeft, pad.PaddingRight = UDim.new(0, 24), UDim.new(0, 24)
		pad.Parent = bg
		local layout = Instance.new("UIListLayout")
		layout.Padding = UDim.new(0, 14)
		layout.SortOrder = Enum.SortOrder.LayoutOrder
		layout.Parent = bg
	end
	local bg = gui:FindFirstChild("Bg")
	for _, c in ipairs(bg:GetChildren()) do
		if c:IsA("TextLabel") then
			c:Destroy()
		end
	end
	local function line(text, size, color, bold, order)
		local t = Instance.new("TextLabel")
		t.BackgroundTransparency = 1
		t.Size = UDim2.new(1, 0, 0, 0)
		t.AutomaticSize = Enum.AutomaticSize.Y
		t.TextWrapped = true
		t.TextXAlignment = Enum.TextXAlignment.Left
		t.Font = bold and Enum.Font.GothamBold or Enum.Font.Gotham
		t.TextSize = size
		t.TextColor3 = color
		t.Text = text
		t.LayoutOrder = order
		t.Parent = bg
	end
	line("South Laine News", 48, Color3.fromRGB(138, 166, 140), true, 0)
	if #latestNews == 0 then
		line("No announcements right now.", 30, Color3.fromRGB(226, 230, 236), false, 1)
	end
	for i, n in ipairs(latestNews) do
		line(n.title .. "  -  " .. n.date, 32, Color3.fromRGB(255, 255, 255), true, i * 2)
		line(n.body, 26, Color3.fromRGB(210, 216, 224), false, i * 2 + 1)
	end
end

task.spawn(function()
	while true do
		if #CollectionService:GetTagged("SISNewsBoard") > 0 then
			local r = request("GET", "news")
			if r.ok and type(r.news) == "table" then
				latestNews = r.news
				for _, part in ipairs(CollectionService:GetTagged("SISNewsBoard")) do
					drawBoard(part)
				end
			end
		end
		task.wait(NEWS_REFRESH_SECONDS)
	end
end)

---------------------------------------------------------------------------
-- Tags
---------------------------------------------------------------------------
for _, part in ipairs(CollectionService:GetTagged("SISClassroom")) do
	setupClassroom(part)
end
CollectionService:GetInstanceAddedSignal("SISClassroom"):Connect(setupClassroom)
for _, part in ipairs(CollectionService:GetTagged("SISAdvisingKiosk")) do
	setupKiosk(part)
end
CollectionService:GetInstanceAddedSignal("SISAdvisingKiosk"):Connect(setupKiosk)
CollectionService:GetInstanceAddedSignal("SISNewsBoard"):Connect(drawBoard)
for _, part in ipairs(CollectionService:GetTagged("SISEnrollKiosk")) do
	setupEnrollKiosk(part)
end
CollectionService:GetInstanceAddedSignal("SISEnrollKiosk"):Connect(setupEnrollKiosk)
