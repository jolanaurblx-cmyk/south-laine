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
local function chooser(parent, title, options, order)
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
		local c = card(sisBody, 1)
		label(c, data.staff and ("You're signed in as " .. data.staff.position .. ". Press K for the staff panel.") or "You aren't enrolled at South Laine Middle School yet. Apply on the SIS Portal website.", 15, INK, false, 1)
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
local getAction, setActions = chooser(staffBody, "Action", { "Warning", "Detention" }, 2)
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
	setActions(player:GetAttribute("SISCanSuspend") and { "Warning", "Detention", "Suspension" } or { "Warning", "Detention" })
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
		return FileReferral:InvokeServer(id, getAction(), reasonBox.Text)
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
