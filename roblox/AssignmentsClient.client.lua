--[[
  South Laine Middle School · Assignments in Roblox (CLIENT)
  Put this LocalScript in StarterPlayer > StarterPlayerScripts.
  Adds an "Assignments" button. Press it (or the J key) to see your classes,
  grades, assignments, scores and feedback from the SIS Portal.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")

local player = Players.LocalPlayer
local remote = ReplicatedStorage:WaitForChild("SIS"):WaitForChild("GetAssignments")

local NAVY = Color3.fromRGB(27, 42, 74)
local SAGE = Color3.fromRGB(122, 148, 118)
local SILVER = Color3.fromRGB(226, 230, 236)
local WHITE = Color3.fromRGB(255, 255, 255)
local INK = Color3.fromRGB(33, 37, 41)
local MUTED = Color3.fromRGB(96, 104, 116)
local RED = Color3.fromRGB(176, 58, 46)

local gui = Instance.new("ScreenGui")
gui.Name = "SISAssignments"
gui.ResetOnSpawn = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = player:WaitForChild("PlayerGui")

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

-- Open button
local openBtn = Instance.new("TextButton")
openBtn.Name = "Open"
openBtn.AnchorPoint = Vector2.new(0, 1)
openBtn.Position = UDim2.new(0, 16, 1, -16)
openBtn.Size = UDim2.new(0, 150, 0, 40)
openBtn.BackgroundColor3 = NAVY
openBtn.TextColor3 = WHITE
openBtn.Font = Enum.Font.GothamBold
openBtn.TextSize = 15
openBtn.Text = "Assignments (J)"
openBtn.Parent = gui
corner(openBtn)

-- Panel
local panel = Instance.new("Frame")
panel.Name = "Panel"
panel.AnchorPoint = Vector2.new(0.5, 0.5)
panel.Position = UDim2.new(0.5, 0, 0.5, 0)
panel.Size = UDim2.new(0.9, 0, 0.8, 0)
panel.BackgroundColor3 = SILVER
panel.Visible = false
panel.Parent = gui
corner(panel, 12)
local maxSize = Instance.new("UISizeConstraint")
maxSize.MaxSize = Vector2.new(620, 640)
maxSize.Parent = panel

local header = Instance.new("Frame")
header.Size = UDim2.new(1, 0, 0, 54)
header.BackgroundColor3 = NAVY
header.Parent = panel
corner(header, 12)
local title = label(header, "South Laine · My Assignments", 18, WHITE, true)
title.Position = UDim2.new(0, 16, 0, 16)
title.Size = UDim2.new(1, -200, 0, 0)

local function headerButton(text, x)
	local b = Instance.new("TextButton")
	b.AnchorPoint = Vector2.new(1, 0.5)
	b.Position = UDim2.new(1, x, 0.5, 0)
	b.Size = UDim2.new(0, 80, 0, 32)
	b.BackgroundColor3 = SAGE
	b.TextColor3 = WHITE
	b.Font = Enum.Font.GothamBold
	b.TextSize = 14
	b.Text = text
	b.Parent = header
	corner(b, 6)
	return b
end
local closeBtn = headerButton("Close", -12)
local refreshBtn = headerButton("Refresh", -100)

local list = Instance.new("ScrollingFrame")
list.Position = UDim2.new(0, 0, 0, 54)
list.Size = UDim2.new(1, 0, 1, -54)
list.BackgroundTransparency = 1
list.BorderSizePixel = 0
list.ScrollBarThickness = 6
list.AutomaticCanvasSize = Enum.AutomaticSize.Y
list.CanvasSize = UDim2.new(0, 0, 0, 0)
list.Parent = panel
pad(list, 14)
local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 10)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = list

local function card(order)
	local f = Instance.new("Frame")
	f.Size = UDim2.new(1, 0, 0, 0)
	f.AutomaticSize = Enum.AutomaticSize.Y
	f.BackgroundColor3 = WHITE
	f.LayoutOrder = order
	f.Parent = list
	corner(f)
	pad(f, 12)
	local l = Instance.new("UIListLayout")
	l.Padding = UDim.new(0, 4)
	l.SortOrder = Enum.SortOrder.LayoutOrder
	l.Parent = f
	return f
end

local function clear()
	for _, c in ipairs(list:GetChildren()) do
		if c:IsA("GuiObject") then
			c:Destroy()
		end
	end
end

local function message(text)
	clear()
	local c = card(1)
	label(c, text, 15, INK, false, 1)
end

local function render(data)
	clear()
	if not data or not data.ok then
		message((data and data.error) or "Couldn't load your assignments.")
		return
	end
	if not data.enrolled then
		message("You aren't enrolled at South Laine Middle School yet. Apply on the SIS Portal website under Admissions.")
		return
	end
	local order = 0
	local function nextOrder()
		order += 1
		return order
	end

	label(list, (data.student.character ~= "" and data.student.character or data.student.username) .. " · " .. data.student.grade .. "th grade · " .. data.term, 14, MUTED, false, nextOrder())

	-- Classes and grades
	local classes = card(nextOrder())
	label(classes, "My Classes", 16, NAVY, true, 1)
	for i, c in ipairs(data.courses) do
		local g = c.grade and (c.grade .. "% " .. c.letter) or "No grade yet"
		label(classes, string.format("P%d  %s · %s  (%s)", c.period, c.course, g, c.teacher), 14, INK, false, i + 1)
	end

	-- Assignments
	label(list, "Assignments", 16, NAVY, true, nextOrder())
	if #data.assignments == 0 then
		local c = card(nextOrder())
		label(c, "No assignments yet.", 14, MUTED, false, 1)
	end
	for _, a in ipairs(data.assignments) do
		local c = card(nextOrder())
		label(c, a.title, 16, INK, true, 1)
		label(c, string.format("%s · %s · %d points · due %s", a.course, a.category, a.points, a.due), 13, MUTED, false, 2)
		local statusText = a.status
		local statusColor = INK
		if a.status == "Graded" or a.status == "Late" then
			statusText = "Score: " .. a.result .. (a.status == "Late" and " · Late" or "")
			statusColor = SAGE
		elseif a.status == "Missing" or a.status == "Past due" then
			statusText = a.status == "Missing" and ("Missing · " .. a.result) or "Past due"
			statusColor = RED
		end
		label(c, statusText, 14, statusColor, true, 3)
		if a.instructions ~= "" then
			label(c, a.instructions, 13, INK, false, 4)
		end
		if a.feedback ~= "" then
			label(c, "Feedback: " .. a.feedback, 13, NAVY, false, 5)
		end
	end
end

local loading = false
local function load(refresh)
	if loading then
		return
	end
	loading = true
	message("Loading…")
	local ok, data = pcall(function()
		return remote:InvokeServer(refresh)
	end)
	loading = false
	render(ok and data or { ok = false, error = "Couldn't load your assignments. Try again." })
end

local function toggle()
	panel.Visible = not panel.Visible
	openBtn.Visible = not panel.Visible
	if panel.Visible then
		load(false)
	end
end

openBtn.Activated:Connect(toggle)
closeBtn.Activated:Connect(toggle)
refreshBtn.Activated:Connect(function()
	load(true)
end)
UserInputService.InputBegan:Connect(function(input, processed)
	if not processed and input.KeyCode == Enum.KeyCode.J then
		toggle()
	end
end)
