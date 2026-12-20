--[[
  South Laine Middle School - SIS Portal connection (CLIENT)
  Put this LocalScript in StarterPlayer > StarterPlayerScripts.
  Works with SISServer.server.lua in ServerScriptService.

  J  = My SIS (classes, grades, assignments, meetings)
  K  = Staff panel (only for staff who linked their Roblox account in the portal)
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")
local TweenService = game:GetService("TweenService")

local player = Players.LocalPlayer
local SIS = ReplicatedStorage:WaitForChild("SIS")
local GetData = SIS:WaitForChild("GetData")
local SubmitAdvising = SIS:WaitForChild("SubmitAdvising")
local FileReferral = SIS:WaitForChild("FileReferral")
local Notify = SIS:WaitForChild("Notify")
local OpenAdvising = SIS:WaitForChild("OpenAdvising")
local SubmitEnroll = SIS:WaitForChild("SubmitEnroll")
local OpenEnroll = SIS:WaitForChild("OpenEnroll")

local NAVY = Color3.fromRGB(19, 35, 63)
local SAGE = Color3.fromRGB(79, 111, 84)
local PANEL = Color3.fromRGB(242, 245, 240)
local WHITE = Color3.fromRGB(255, 255, 255)
local INK = Color3.fromRGB(19, 35, 63)
local MUTED = Color3.fromRGB(91, 102, 118)
local RED = Color3.fromRGB(176, 58, 46)

local gui = Instance.new("ScreenGui")
gui.Name = "SISPortal"
gui.ResetOnSpawn = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = player:WaitForChild("PlayerGui")

---------------------------------------------------------------------------
-- Small UI helpers
---------------------------------------------------------------------------
local function corner(parent, r)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, r or 8)
	c.Parent = parent
end
local function pad(parent, px)
	local p = Instance.new("UIPadding")
	p.PaddingTop, p.PaddingBottom = UDim.new(0, px), UDim.new(0, px)
	p.PaddingLeft, p.PaddingRight = UDim.new(0, px), UDim.new(0, px)
	p.Parent = parent
end
local function vlist(parent, gap)
	local l = Instance.new("UIListLayout")
	l.Padding = UDim.new(0, gap or 8)
	l.SortOrder = Enum.SortOrder.LayoutOrder
	l.Parent = parent
	return l
end
local function label(parent, text, size, color, bold, order)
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
	t.LayoutOrder = order or 0
	t.Parent = parent
	return t
end
local function button(parent, text, color, order)
	local b = Instance.new("TextButton")
	b.Size = UDim2.new(1, 0, 0, 38)
	b.BackgroundColor3 = color or SAGE
	b.TextColor3 = WHITE
	b.Font = Enum.Font.GothamBold
	b.TextSize = 15
	b.Text = text
	b.LayoutOrder = order or 0
	b.AutoButtonColor = true
	b.Parent = parent
	corner(b, 8)
	return b
end
-- A button that cycles through a list of choices (simpler than a dropdown).
local function chooser(parent, title, options, order, onChange)
	local holder = Instance.new("Frame")
	holder.BackgroundTransparency = 1
	holder.Size = UDim2.new(1, 0, 0, 0)
	holder.AutomaticSize = Enum.AutomaticSize.Y
	holder.LayoutOrder = order or 0
	holder.Parent = parent
	vlist(holder, 4)
	label(holder, title, 13, MUTED, true, 1)
	local b = Instance.new("TextButton")
	b.Size = UDim2.new(1, 0, 0, 36)
	b.BackgroundColor3 = WHITE
	b.TextColor3 = INK
	b.Font = Enum.Font.Gotham
	b.TextSize = 14
	b.TextXAlignment = Enum.TextXAlignment.Left
	b.LayoutOrder = 2
	b.Parent = holder
	corner(b, 6)
	pad(b, 8)
	local index = 1
	local function show()
		b.Text = (options[index] or "") .. "   >"
	end
	show()
	b.Activated:Connect(function()
		index = index % #options + 1
		show()
		if onChange then
			onChange(options[index])
		end
	end)
	return function()
		return options[index]
	end, function(newOptions)
		options = newOptions
		index = 1
		show()
	end
end
local function textBox(parent, title, placeholder, order, tall)
	local holder = Instance.new("Frame")
	holder.BackgroundTransparency = 1
	holder.Size = UDim2.new(1, 0, 0, 0)
	holder.AutomaticSize = Enum.AutomaticSize.Y
	holder.LayoutOrder = order or 0
	holder.Parent = parent
	vlist(holder, 4)
	label(holder, title, 13, MUTED, true, 1)
	local box = Instance.new("TextBox")
	box.Size = UDim2.new(1, 0, 0, tall and 80 or 36)
	box.BackgroundColor3 = WHITE
	box.TextColor3 = INK
	box.PlaceholderText = placeholder
	box.PlaceholderColor3 = MUTED
	box.Font = Enum.Font.Gotham
	box.TextSize = 14
	box.Text = ""
	box.ClearTextOnFocus = false
	box.TextWrapped = true
	box.MultiLine = tall == true
	box.TextXAlignment = Enum.TextXAlignment.Left
	box.TextYAlignment = tall and Enum.TextYAlignment.Top or Enum.TextYAlignment.Center
	box.LayoutOrder = 2
	box.Parent = holder
	corner(box, 6)
	pad(box, 8)
	return box
end

-- A window with a title bar, close button and scrolling body.
local function window(titleText, maxW, maxH)
	local frame = Instance.new("Frame")
	frame.AnchorPoint = Vector2.new(0.5, 0.5)
	frame.Position = UDim2.fromScale(0.5, 0.5)
	frame.Size = UDim2.fromScale(0.92, 0.82)
	frame.BackgroundColor3 = PANEL
	frame.Visible = false
	frame.Parent = gui
	corner(frame, 12)
	local limit = Instance.new("UISizeConstraint")
	limit.MaxSize = Vector2.new(maxW, maxH)
	limit.Parent = frame
	local bar = Instance.new("Frame")
	bar.Size = UDim2.new(1, 0, 0, 52)
	bar.BackgroundColor3 = NAVY
	bar.Parent = frame
	corner(bar, 12)
	local title = label(bar, titleText, 18, WHITE, true)
	title.Position = UDim2.new(0, 16, 0, 15)
	title.Size = UDim2.new(1, -110, 0, 0)
	local close = Instance.new("TextButton")
	close.AnchorPoint = Vector2.new(1, 0.5)
	close.Position = UDim2.new(1, -10, 0.5, 0)
	close.Size = UDim2.new(0, 80, 0, 32)
	close.BackgroundColor3 = SAGE
	close.TextColor3 = WHITE
	close.Font = Enum.Font.GothamBold
	close.TextSize = 14
	close.Text = "Close"
	close.Parent = bar
	corner(close, 6)
	local body = Instance.new("ScrollingFrame")
	body.Position = UDim2.new(0, 0, 0, 52)
	body.Size = UDim2.new(1, 0, 1, -52)
	body.BackgroundTransparency = 1
	body.BorderSizePixel = 0
	body.ScrollBarThickness = 6
	body.AutomaticCanvasSize = Enum.AutomaticSize.Y
	body.CanvasSize = UDim2.new()
	body.Parent = frame
	pad(body, 14)
	vlist(body, 10)
	close.Activated:Connect(function()
		frame.Visible = false
	end)
	return frame, body, bar
end
local function card(parent, order, color)
	local f = Instance.new("Frame")
	f.Size = UDim2.new(1, 0, 0, 0)
	f.AutomaticSize = Enum.AutomaticSize.Y
	f.BackgroundColor3 = color or WHITE
	f.LayoutOrder = order
	f.Parent = parent
	corner(f)
	pad(f, 12)
	vlist(f, 4)
	return f
end
local function clear(body)
	for _, c in ipairs(body:GetChildren()) do
		if c:IsA("GuiObject") then
			c:Destroy()
		end
	end
end

---------------------------------------------------------------------------
-- Notices (top of the screen)
---------------------------------------------------------------------------
local notices = Instance.new("Frame")
notices.AnchorPoint = Vector2.new(0.5, 0)
notices.Position = UDim2.new(0.5, 0, 0, 12)
notices.Size = UDim2.new(0.9, 0, 0, 0)
notices.AutomaticSize = Enum.AutomaticSize.Y
notices.BackgroundTransparency = 1
notices.Parent = gui
local nl = vlist(notices, 6)
nl.HorizontalAlignment = Enum.HorizontalAlignment.Center
local noticeLimit = Instance.new("UISizeConstraint")
noticeLimit.MaxSize = Vector2.new(520, 400)
noticeLimit.Parent = notices

local function notice(text, ok)
	local f = Instance.new("Frame")
	f.Size = UDim2.new(1, 0, 0, 0)
	f.AutomaticSize = Enum.AutomaticSize.Y
	f.BackgroundColor3 = ok and NAVY or RED
	f.Parent = notices
	corner(f, 10)
	pad(f, 12)
	local t = label(f, text, 15, WHITE, false)
	t.TextXAlignment = Enum.TextXAlignment.Center
	task.delay(6, function()
		local tween = TweenService:Create(f, TweenInfo.new(0.4), { BackgroundTransparency = 1 })
		TweenService:Create(t, TweenInfo.new(0.4), { TextTransparency = 1 }):Play()
		tween:Play()
		tween.Completed:Wait()
		f:Destroy()
	end)
end
Notify.OnClientEvent:Connect(function(n)
	if type(n) == "table" and type(n.text) == "string" then
		notice(n.text, n.ok ~= false)
	end
end)

---------------------------------------------------------------------------
-- My SIS panel
---------------------------------------------------------------------------
local sisFrame, sisBody = window("South Laine - My SIS", 620, 640)
local tabRow = Instance.new("Frame")
tabRow.BackgroundTransparency = 1
tabRow.Size = UDim2.new(1, 0, 0, 34)
tabRow.LayoutOrder = 0
local currentTab = "Assignments"
local lastData = nil

local renderSIS -- forward declaration
local renderEnrollStatus -- forward declaration
local openEnrollForm -- forward declaration

local function tabs()
	local row = tabRow:Clone()
	row.Parent = sisBody
	local h = Instance.new("UIListLayout")
	h.FillDirection = Enum.FillDirection.Horizontal
	h.Padding = UDim.new(0, 6)
	h.Parent = row
	for _, name in ipairs({ "Assignments", "Classes", "Meetings" }) do
		local b = Instance.new("TextButton")
		b.Size = UDim2.new(0, 120, 1, 0)
		b.BackgroundColor3 = name == currentTab and SAGE or WHITE
		b.TextColor3 = name == currentTab and WHITE or INK
		b.Font = Enum.Font.GothamBold
		b.TextSize = 14
		b.Text = name
		b.Parent = row
		corner(b, 8)
		b.Activated:Connect(function()
			currentTab = name
			renderSIS(lastData)
		end)
	end
end

renderSIS = function(data)
	clear(sisBody)
	if not data or not data.ok then
		local c = card(sisBody, 1)
		label(c, (data and data.message) or "Couldn't load your SIS information.", 15, INK, false, 1)
		return
	end
	if not data.enrolled then
		if data.staff then
			local c = card(sisBody, 1)
			label(c, "You're signed in as " .. data.staff.position .. ". Press K for the staff panel.", 15, INK, false, 1)
			return
		end
		renderEnrollStatus(data.enroll)
		return
	end
	local s = data.student
	label(sisBody, (s.character ~= "" and s.character or s.username) .. " - " .. s.grade .. "th grade - " .. data.term, 14, MUTED, false, -1)
	tabs()
	local order = 1
	local function nextOrder()
		order = order + 1
		return order
	end
	if currentTab == "Classes" then
		for _, c in ipairs(data.courses) do
			local f = card(sisBody, nextOrder())
			label(f, "Period " .. c.period .. " - " .. c.course, 15, INK, true, 1)
			label(f, (c.grade and (c.grade .. "% " .. c.letter) or "No grade yet") .. " - " .. c.teacher, 14, MUTED, false, 2)
		end
	elseif currentTab == "Meetings" then
		if #data.meetings == 0 then
			local f = card(sisBody, nextOrder())
			label(f, "No advising meetings. Visit the advising kiosk to request one.", 14, MUTED, false, 1)
		end
		for _, m in ipairs(data.meetings) do
			local f = card(sisBody, nextOrder())
			label(f, m.topic, 15, INK, true, 1)
			if m.status == "Scheduled" then
				label(f, "Scheduled: " .. m.when .. " - " .. m.where .. (m.with ~= "" and (" - with " .. m.with) or ""), 14, SAGE, true, 2)
				if m.message ~= "" then
					label(f, m.message, 13, INK, false, 3)
				end
			else
				label(f, "Waiting for an advisor to schedule it.", 14, MUTED, false, 2)
			end
		end
	else
		if #data.assignments == 0 then
			local f = card(sisBody, nextOrder())
			label(f, "No assignments yet.", 14, MUTED, false, 1)
		end
		for _, a in ipairs(data.assignments) do
			local f = card(sisBody, nextOrder())
			label(f, a.title, 15, INK, true, 1)
			label(f, a.course .. " - " .. a.category .. " - " .. a.points .. " points - due " .. a.due, 13, MUTED, false, 2)
			local text, color = a.status, INK
			if a.status == "Graded" or a.status == "Late" then
				text, color = "Score: " .. a.result .. (a.status == "Late" and " - Late" or ""), SAGE
			elseif a.status == "Missing" then
				text, color = "Missing - " .. a.result, RED
			elseif a.status == "Past due" then
				color = RED
			end
			label(f, text, 14, color, true, 3)
			if a.instructions ~= "" then
				label(f, a.instructions, 13, INK, false, 4)
			end
			if a.feedback ~= "" then
				label(f, "Feedback: " .. a.feedback, 13, NAVY, false, 5)
			end
		end
	end
	local refresh = button(sisBody, "Refresh", NAVY, 1000)
	refresh.Activated:Connect(function()
		clear(sisBody)
		label(sisBody, "Loading...", 15, MUTED, false, 1)
		local ok, d = pcall(function()
			return GetData:InvokeServer(true)
		end)
		lastData = ok and d or nil
		renderSIS(lastData)
	end)
end

local function openSIS()
	if sisFrame.Visible then
		sisFrame.Visible = false
		return
	end
	sisFrame.Visible = true
	clear(sisBody)
	label(sisBody, "Loading...", 15, MUTED, false, 1)
	local ok, d = pcall(function()
		return GetData:InvokeServer(false)
	end)
	lastData = ok and d or nil
	renderSIS(lastData)
end

---------------------------------------------------------------------------
-- Advising request form (opened by the kiosk)
---------------------------------------------------------------------------
local advFrame, advBody = window("Request an Advising Meeting", 480, 560)
local getTopic, setTopic = chooser(advBody, "Topic (tap to change)", { "..." }, 1)
local getTime, setTime = chooser(advBody, "When works for you", { "..." }, 2)
local getPlace, setPlace = chooser(advBody, "Where", { "..." }, 3)
local detailBox = textBox(advBody, "What would you like to talk about?", "A few sentences", 4, true)
local sendAdv = button(advBody, "Send Request", SAGE, 5)
local sending = false
sendAdv.Activated:Connect(function()
	if sending then
		return
	end
	sending = true
	sendAdv.Text = "Sending..."
	local ok, r = pcall(function()
		return SubmitAdvising:InvokeServer({ topic = getTopic(), preferredTime = getTime(), place = getPlace(), detail = detailBox.Text })
	end)
	sending = false
	sendAdv.Text = "Send Request"
	if ok and type(r) == "table" then
		notice(r.message, r.ok)
		if r.ok then
			advFrame.Visible = false
			detailBox.Text = ""
		end
	else
		notice("Couldn't send your request. Try again.", false)
	end
end)
OpenAdvising.OnClientEvent:Connect(function(lists)
	setTopic(lists.topics)
	setTime(lists.times)
	setPlace(lists.places)
	advFrame.Visible = true
	sisFrame.Visible = false
end)

---------------------------------------------------------------------------
-- Staff panel
---------------------------------------------------------------------------
local staffFrame, staffBody = window("SIS Staff - File a Referral", 480, 560)
label(staffBody, "Referrals go straight to the SIS Portal and the student's record.", 13, MUTED, false, 0)
local getStudent, setStudents = chooser(staffBody, "Student (players in this server)", { "..." }, 1)
local getAction, setActions = chooser(staffBody, "Referral type (click to change)", { "Verbal Warning" }, 2)
local refIds = { ["Verbal Warning"] = "Warning" }

-- Referral types this staff member may file (sent by the SIS Portal)
local function refList()
	local names = {}
	refIds = {}
	for entry in string.gmatch(player:GetAttribute("SISRefTypes") or "", "[^|]+") do
		local id, name = string.match(entry, "^([^=]+)=(.+)$")
		if id then
			table.insert(names, name)
			refIds[name] = id
		end
	end
	if #names == 0 then
		names = { "Verbal Warning" }
		refIds["Verbal Warning"] = "Warning"
	end
	return names
end
local reasonBox = textBox(staffBody, "Reason", "What happened", 3, true)
local sendRef = button(staffBody, "File Referral", RED, 4)
local playerIds = {}

local function openStaff()
	if not player:GetAttribute("SISStaff") then
		notice("The staff panel is for staff who linked their Roblox account in the SIS Portal.", false)
		return
	end
	if staffFrame.Visible then
		staffFrame.Visible = false
		return
	end
	local names = {}
	playerIds = {}
	for _, p in ipairs(Players:GetPlayers()) do
		if p ~= player then
			local label_ = p.DisplayName ~= p.Name and (p.DisplayName .. " (@" .. p.Name .. ")") or p.Name
			table.insert(names, label_)
			playerIds[label_] = p.UserId
		end
	end
	if #names == 0 then
		notice("There are no other players in this server.", false)
		return
	end
	setStudents(names)
	setActions(refList())
	staffFrame.Visible = true
end

local filing = false
sendRef.Activated:Connect(function()
	if filing then
		return
	end
	local who = getStudent()
	local id = playerIds[who]
	if not id then
		notice("Pick a student.", false)
		return
	end
	filing = true
	sendRef.Text = "Filing..."
	local ok, r = pcall(function()
		return FileReferral:InvokeServer(id, refIds[getAction()] or getAction(), reasonBox.Text)
	end)
	filing = false
	sendRef.Text = "File Referral"
	if ok and type(r) == "table" then
		notice(r.message, r.ok)
		if r.ok then
			reasonBox.Text = ""
			staffFrame.Visible = false
		end
	else
		notice("Couldn't file the referral. Try again.", false)
	end
end)


---------------------------------------------------------------------------
-- Enrollment (for players who aren't students yet)
---------------------------------------------------------------------------
local STATUS_TEXT = {
	["Pending"] = "Your enrollment form is waiting for the enrollment office to review it.",
	["Lottery pool"] = "Your grade is full, so your form is in the enrollment lottery. Seats are drawn at random.",
	["Waitlisted"] = "You're on the waitlist. If a seat opens, the enrollment office may offer it to you.",
	["Accepted"] = "You've been accepted! Your student record is being set up. Rejoin in a moment.",
	["Declined"] = "Your last enrollment form wasn't accepted. You can apply again.",
}

renderEnrollStatus = function(info)
	local c = card(sisBody, 1)
	label(c, "Enroll at South Laine Middle School", 17, INK, true, 1)
	if not info then
		label(c, "Enrollment information isn't available right now.", 14, MUTED, false, 2)
		return
	end
	local app = info.application
	if app then
		label(c, app.character .. " - " .. app.grade .. "th grade - " .. app.status .. (app.status == "Waitlisted" and app.waitlist and (" #" .. app.waitlist) or ""), 14, NAVY, true, 2)
		label(c, STATUS_TEXT[app.status] or "", 14, INK, false, 3)
	end
	if app and not app.canReapply then
		return
	end
	if not info.open then
		label(c, "Enrollment is closed right now. Watch the News board and the Laine ISD Discord for the next enrollment period.", 14, MUTED, false, 4)
		return
	end
	label(c, "Seats open: 6th grade " .. info.seats["6"] .. " - 7th grade " .. info.seats["7"] .. ". If a grade is full, your form enters a random lottery.", 14, MUTED, false, 4)
	local b = button(c, "Fill Out the Enrollment Form", SAGE, 5)
	b.Activated:Connect(function()
		openEnrollForm(info)
	end)
end

local enFrame, enBody = window("South Laine - Enrollment Form", 520, 680)
label(enBody, "This is a roleplay form. Fill it out as your character, and don't share your real name, age, address or school.", 13, MUTED, false, 0)
local enName = textBox(enBody, "Character name", "First and last name", 1, false)
local getElective, setElectives = chooser(enBody, "Elective", { "Visual Art" }, 3)
local enAllElectives = {}
local getGrade = chooser(enBody, "Grade (tap to change)", { "6th grade", "7th grade" }, 2, function(choice)
	local g = choice == "7th grade" and 7 or 6
	local list = {}
	for _, e in ipairs(enAllElectives) do
		for _, gg in ipairs(e.grades) do
			if gg == g then
				table.insert(list, e.name)
			end
		end
	end
	setElectives(#list > 0 and list or { "Visual Art" })
end)

-- Tap-to-toggle buttons for picking several options.
local function toggles(parent, title, order)
	local holder = Instance.new("Frame")
	holder.BackgroundTransparency = 1
	holder.Size = UDim2.new(1, 0, 0, 0)
	holder.AutomaticSize = Enum.AutomaticSize.Y
	holder.LayoutOrder = order
	holder.Parent = parent
	vlist(holder, 4)
	label(holder, title, 13, MUTED, true, 1)
	local grid = Instance.new("Frame")
	grid.BackgroundTransparency = 1
	grid.Size = UDim2.new(1, 0, 0, 0)
	grid.AutomaticSize = Enum.AutomaticSize.Y
	grid.LayoutOrder = 2
	grid.Parent = holder
	local g = Instance.new("UIGridLayout")
	g.CellSize = UDim2.new(0.5, -4, 0, 34)
	g.CellPadding = UDim2.new(0, 8, 0, 6)
	g.SortOrder = Enum.SortOrder.LayoutOrder
	g.Parent = grid
	local picked = {}
	local function set(options)
		for _, ch in ipairs(grid:GetChildren()) do
			if ch:IsA("TextButton") then
				ch:Destroy()
			end
		end
		picked = {}
		for i, opt in ipairs(options) do
			local t = Instance.new("TextButton")
			t.BackgroundColor3 = WHITE
			t.TextColor3 = INK
			t.Font = Enum.Font.Gotham
			t.TextSize = 13
			t.TextWrapped = true
			t.Text = opt
			t.LayoutOrder = i
			t.Parent = grid
			corner(t, 6)
			t.Activated:Connect(function()
				picked[opt] = not picked[opt]
				t.BackgroundColor3 = picked[opt] and SAGE or WHITE
				t.TextColor3 = picked[opt] and WHITE or INK
				t.Text = (picked[opt] and "[x] " or "") .. opt
			end)
		end
	end
	local function get()
		local out = {}
		for opt, on in pairs(picked) do
			if on then
				table.insert(out, opt)
			end
		end
		return out
	end
	return get, set
end

local getSessions, setSessions = toggles(enBody, "Sessions you can attend (pick at least two)", 4)
local getClubs, setClubs = toggles(enBody, "Clubs (optional)", 5)
local getPrograms, setPrograms = toggles(enBody, "Academic programs (optional): Honors, Special Education, Alternative Education", 6)
local getHeard, setHeard = chooser(enBody, "How did you hear about us?", { "A friend" }, 7)
local enBg = textBox(enBody, "Character background", "A few sentences about your character", 8, true)
local getAgree, setAgree = toggles(enBody, "Agreements (tap all three)", 9)
local AGREEMENTS = {
	"I'll follow the Roblox Community Standards.",
	"I'll follow South Laine's core values and the school rules.",
	"I'll stay in character and won't share real personal information.",
}
local enSend = button(enBody, "Submit Enrollment Form", SAGE, 9)
local enSending = false

openEnrollForm = function(info)
	local o = info.options or {}
	enAllElectives = o.electives or {}
	setSessions(o.days or { "Monday", "Tuesday", "Wednesday", "Thursday" })
	setClubs(o.clubs or {})
	setPrograms(o.programs or { "Honors", "Special Education", "Alternative Education" })
	setHeard(o.heard or { "A friend" })
	setAgree(AGREEMENTS)
	local list = {}
	for _, e in ipairs(enAllElectives) do
		for _, gg in ipairs(e.grades) do
			if gg == (getGrade() == "7th grade" and 7 or 6) then
				table.insert(list, e.name)
			end
		end
	end
	setElectives(#list > 0 and list or { "Visual Art" })
	sisFrame.Visible = false
	enFrame.Visible = true
end

enSend.Activated:Connect(function()
	if enSending then
		return
	end
	local agreed = getAgree()
	enSending = true
	enSend.Text = "Sending..."
	local ok, r = pcall(function()
		return SubmitEnroll:InvokeServer({
			character = enName.Text, grade = getGrade() == "7th grade" and 7 or 6, elective = getElective(),
			sessions = getSessions(), clubs = getClubs(), programs = getPrograms(), heard = getHeard(), background = enBg.Text,
			agree1 = #agreed >= 3, agree2 = #agreed >= 3, agree3 = #agreed >= 3,
		})
	end)
	enSending = false
	enSend.Text = "Submit Enrollment Form"
	if ok and type(r) == "table" then
		notice(r.message, r.ok)
		if r.ok then
			enFrame.Visible = false
			enName.Text = ""
			enBg.Text = ""
		end
	else
		notice("Couldn't send your form. Try again.", false)
	end
end)

OpenEnroll.OnClientEvent:Connect(function()
	local ok, d = pcall(function()
		return GetData:InvokeServer(true)
	end)
	if not ok or type(d) ~= "table" or not d.ok then
		notice((type(d) == "table" and d.message) or "Couldn't load the enrollment form.", false)
		return
	end
	if d.enrolled then
		notice("You're already a South Laine student. Press J to see your classes.", true)
		return
	end
	local info = d.enroll
	if not info then
		notice("Enrollment isn't available right now.", false)
	elseif info.application and not info.application.canReapply then
		notice(STATUS_TEXT[info.application.status] or "Your enrollment form is in review.", true)
	elseif not info.open then
		notice("Enrollment is closed right now.", false)
	else
		openEnrollForm(info)
	end
end)

---------------------------------------------------------------------------
-- Buttons and keys
---------------------------------------------------------------------------
local dock = Instance.new("Frame")
dock.AnchorPoint = Vector2.new(0, 1)
dock.Position = UDim2.new(0, 16, 1, -16)
dock.Size = UDim2.new(0, 150, 0, 0)
dock.AutomaticSize = Enum.AutomaticSize.Y
dock.BackgroundTransparency = 1
dock.Parent = gui
vlist(dock, 6)
local sisBtn = button(dock, "My SIS (J)", NAVY, 2)
local staffBtn = button(dock, "Staff (K)", RED, 1)
staffBtn.Visible = player:GetAttribute("SISStaff") == true
player:GetAttributeChangedSignal("SISStaff"):Connect(function()
	staffBtn.Visible = player:GetAttribute("SISStaff") == true
end)
sisBtn.Activated:Connect(openSIS)
staffBtn.Activated:Connect(openStaff)
UserInputService.InputBegan:Connect(function(input, processed)
	if processed then
		return
	end
	if input.KeyCode == Enum.KeyCode.J then
		openSIS()
	elseif input.KeyCode == Enum.KeyCode.K and player:GetAttribute("SISStaff") then
		openStaff()
	end
end)
