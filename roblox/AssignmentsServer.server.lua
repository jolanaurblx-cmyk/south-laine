--[[
  South Laine Middle School · Assignments in Roblox (SERVER)
  Put this Script in ServerScriptService.

  Shows each student their classes, grades, assignments, scores and feedback from the
  SIS Portal. It only reads; teachers post and score assignments in the portal.

  Setup (full steps are in the README, "Roblox game connection")
  1. In Vercel, add SIS_GAME_KEY: a long random password (at least 24 characters). Redeploy.
  2. Creator Hub > your experience > Secrets > Create Secret:
       Name:   SIS_GAME_KEY
       Secret: the same value as in Vercel
       Domain: your site's address without https://, for example south-laine.vercel.app
  3. In Studio: Game Settings > Security > turn on "Allow HTTP Requests".
  4. Change API_URL below to your site's address.
  5. Put AssignmentsClient.client.lua in StarterPlayer > StarterPlayerScripts.

  Secrets only work in live servers and Team Test, not in a local Play test.
]]

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local API_URL = "https://YOUR-SITE.vercel.app/api/game"
local CACHE_SECONDS = 60 -- how long to reuse a student's data before asking the portal again
local MIN_REFRESH_SECONDS = 10 -- the Refresh button can't ask more often than this

local folder = ReplicatedStorage:FindFirstChild("SIS") or Instance.new("Folder")
folder.Name = "SIS"
folder.Parent = ReplicatedStorage

local getAssignments = folder:FindFirstChild("GetAssignments") or Instance.new("RemoteFunction")
getAssignments.Name = "GetAssignments"
getAssignments.Parent = folder

local cache = {} -- [userId] = { at = os.clock(), data = table }

local function fetch(player)
	local okSecret, secret = pcall(function()
		return HttpService:GetSecret("SIS_GAME_KEY")
	end)
	if not okSecret then
		return { ok = false, error = "The SIS game key isn't set up yet. Secrets only work in live servers and Team Test." }
	end

	local url = string.format("%s?a=assignments&userId=%d&username=%s", API_URL, player.UserId, HttpService:UrlEncode(player.Name))
	local okReq, res = pcall(function()
		return HttpService:RequestAsync({
			Url = url,
			Method = "GET",
			Headers = {
				["Authorization"] = secret:AddPrefix("Bearer "),
				["Accept"] = "application/json",
			},
		})
	end)
	if not okReq then
		warn("[SIS] Request failed: " .. tostring(res))
		return { ok = false, error = "Couldn't reach the SIS Portal. Try again in a minute." }
	end

	local decoded
	pcall(function()
		decoded = HttpService:JSONDecode(res.Body)
	end)
	if not res.Success then
		local msg = (type(decoded) == "table" and decoded.error) or ("SIS Portal error " .. tostring(res.StatusCode))
		warn("[SIS] " .. msg)
		return { ok = false, error = msg }
	end
	if type(decoded) ~= "table" then
		return { ok = false, error = "The SIS Portal sent an unexpected reply." }
	end
	return decoded
end

getAssignments.OnServerInvoke = function(player, refresh)
	local c = cache[player.UserId]
	if c then
		local age = os.clock() - c.at
		if age < MIN_REFRESH_SECONDS or (age < CACHE_SECONDS and not refresh) then
			return c.data
		end
	end
	local data = fetch(player)
	if data.ok then
		cache[player.UserId] = { at = os.clock(), data = data }
	end
	return data
end

Players.PlayerRemoving:Connect(function(player)
	cache[player.UserId] = nil
end)
