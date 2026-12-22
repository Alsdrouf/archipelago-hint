/**
 * PopTracker's Lua interface, written in Lua over a few plain host
 * functions. Runs before the pack's init.lua. See PopTracker's PACKS.md and
 * AUTOTRACKING.md.
 */
export const PRELUDE: string = String.raw`
local H = __host
__host = nil

PopVersion = "0.32.0"
AccessibilityLevel = { None = 0, Partial = 1, Inspect = 3, SequenceBreak = 5, Normal = 6, Cleared = 7 }
Highlight = { Avoid = -1, None = 0, NoPriority = 1, Unspecified = 2, Priority = 3 }

local function report(err)
  H.log(debug.traceback(tostring(err), 2), true)
end

-- Runs pack code, writing its errors to the pack's messages instead of stopping.
local function try(f, ...)
  local ok, result = xpcall(f, report, ...)
  if ok then return result end
  return nil
end

print = function(...)
  local parts = {}
  for i = 1, select("#", ...) do parts[#parts + 1] = tostring((select(i, ...))) end
  H.log(table.concat(parts, "\t"), false)
end

-- Items and locations live in the page's model. Lua sees them through proxies.
local proxies = {}
local function overlaySetter(kind, id, property)
  return function(_, value) H.set(kind, id, property, value) end
end
local function ignore() end
local methods = {
  SetOverlay = function(kind, id) return overlaySetter(kind, id, "BadgeText") end,
  SetOverlayColor = function(kind, id) return overlaySetter(kind, id, "BadgeTextColor") end,
  SetOverlayBackground = function() return ignore end,
  SetOverlayFontSize = function() return ignore end,
  SetOverlayAlign = function() return ignore end,
}
local function proxy(kind, id)
  local key = kind .. ":" .. id
  local existing = proxies[key]
  if existing then return existing end
  local made = setmetatable({}, {
    __index = function(_, property)
      local method = methods[property]
      if method then return method(kind, id) end
      if property == "Owner" then return {} end
      return H.get(kind, id, property)
    end,
    __newindex = function(_, property, value) H.set(kind, id, property, value) end,
    __tostring = function() return key end,
  })
  proxies[key] = made
  return made
end

-- Custom items that a pack makes in Lua.
local luaItems = {}
local luaOrder = {}
local LuaItem = {}
function LuaItem:Set(key, value)
  if type(self.ItemState) ~= "table" then self.ItemState = {} end
  if self.ItemState[key] == value then return false end
  self.ItemState[key] = value
  if self.PropertyChangedFunc then try(self.PropertyChangedFunc, self, key, value) end
  H.luaChanged(self.__id)
  return true
end
function LuaItem:Get(key)
  if type(self.ItemState) ~= "table" then return nil end
  return self.ItemState[key]
end
function LuaItem:SetOverlay(text) self.BadgeText = tostring(text) end
function LuaItem:SetOverlayColor(color) self.BadgeTextColor = tostring(color) end
LuaItem.SetOverlayBackground = ignore
LuaItem.SetOverlayFontSize = ignore
LuaItem.SetOverlayAlign = ignore

local function canProvide(item, code)
  if type(item.PotentialCodes) == "table" then
    for _, potential in ipairs(item.PotentialCodes) do
      if potential == code then return true end
    end
    return false
  end
  if item.CanProvideCodeFunc then return try(item.CanProvideCodeFunc, item, code) == true end
  return false
end

local function provides(item, code)
  if not item.ProvidesCodeFunc then return 0 end
  local result = try(item.ProvidesCodeFunc, item, code)
  if result == true then return 1 end
  if type(result) == "number" then return result end
  return 0
end

Tracker = {
  ActiveVariantUID = H.variant(),
  BulkUpdate = false,
  AllowDeferredLogicUpdate = false,
}
function Tracker:AddItems(path) return H.addItems(path) end
function Tracker:AddMaps(path) return H.addMaps(path) end
function Tracker:AddLocations(path) return H.addLocations(path) end
function Tracker:AddLayouts(path) return H.addLayouts(path) end
function Tracker:AddClasses(path) return H.addClasses(path) end
function Tracker:UiHint() end
function Tracker:OpenLink() return false end
function Tracker:FindObjectForCode(code)
  if type(code) ~= "string" then return nil end
  local found = H.find(code)
  if found then
    local kind, id = found:match("^(%a+):(.*)$")
    return proxy(kind, id)
  end
  for _, id in ipairs(luaOrder) do
    if canProvide(luaItems[id], code) then return luaItems[id] end
  end
  return nil
end
function Tracker:ProviderCountForCode(code)
  local count = H.count(code)
  for _, id in ipairs(luaOrder) do count = count + provides(luaItems[id], code) end
  return count
end

ScriptHost = {}
local loaded = {}
local function runFile(path, ...)
  local source = H.read(path)
  if source == nil then return false, nil end
  local chunk, err = load(source, "@" .. path, "t")
  if not chunk then error(err, 0) end
  return true, chunk(...)
end
function ScriptHost:LoadScript(path)
  local found = runFile(path)
  if not found then error("Missing script: " .. tostring(path), 2) end
  return true
end
function require(name)
  if loaded[name] ~= nil then return loaded[name] end
  local path = name:gsub("%.", "/")
  for _, candidate in ipairs({ "scripts/" .. path .. ".lua", "scripts/" .. path .. "/init.lua", path .. ".lua", path .. "/init.lua" }) do
    local found, result = runFile(candidate, name)
    if found then
      if result == nil then result = true end
      loaded[name] = result
      return result
    end
  end
  error("Module not found: " .. name, 2)
end
function ScriptHost:CreateLuaItem()
  local id = H.newLuaItem()
  -- Fields sit apart from the item, so that every change is seen.
  local fields = { __id = id, Type = "custom", Owner = {}, Name = "", ItemState = {} }
  local item = setmetatable({}, {
    __index = function(_, key)
      local value = fields[key]
      if value ~= nil then return value end
      return LuaItem[key]
    end,
    __newindex = function(_, key, value)
      fields[key] = value
      H.luaChanged(id)
    end,
  })
  luaItems[id] = item
  luaOrder[#luaOrder + 1] = id
  return item
end

local codeWatches = {}
local sectionHandlers = {}
local frameHandlers = {}
local function named(list, name, value)
  for _, entry in ipairs(list) do
    if entry.name == name then entry.value = value return name end
  end
  list[#list + 1] = { name = name, value = value }
  return name
end
local function unnamed(list, name)
  for index, entry in ipairs(list) do
    if entry.name == name then table.remove(list, index) return true end
  end
  return false
end
function ScriptHost:AddWatchForCode(name, code, callback) return named(codeWatches, name, { code = code, callback = callback }) end
function ScriptHost:RemoveWatchForCode(name) return unnamed(codeWatches, name) end
function ScriptHost:AddOnLocationSectionChangedHandler(name, callback) return named(sectionHandlers, name, callback) end
function ScriptHost:RemoveOnLocationSectionChangedHandler(name) return unnamed(sectionHandlers, name) end
ScriptHost.RemoveOnLocationSectionHandler = ScriptHost.RemoveOnLocationSectionChangedHandler
function ScriptHost:AddOnFrameHandler(name, callback) return named(frameHandlers, name, callback) end
function ScriptHost:RemoveOnFrameHandler(name) return unnamed(frameHandlers, name) end
-- Game memory isn't read here: the server says what was found.
function ScriptHost:AddMemoryWatch(name) return name end
function ScriptHost:RemoveMemoryWatch() return true end
function ScriptHost:AddVariableWatch(name) return name end
function ScriptHost:RemoveVariableWatch() return true end
function ScriptHost:RunScriptAsync(path, arg, done)
  _G.arg = arg
  local _, result = runFile(path)
  if done then try(done, result) end
end
function ScriptHost:RunStringAsync(source, arg, done)
  _G.arg = arg
  local chunk = load(source, "=async", "t")
  local result = chunk and try(chunk) or nil
  if done then try(done, result) end
end
function ScriptHost:AsyncProgress() end

ImageReference = {}
function ImageReference:FromPackRelativePath(path) return path end
function ImageReference:FromImageReference(original, mods)
  if mods == nil or mods == "" then return original end
  -- A line break keeps the path apart from the mods, which use "|" themselves.
  return original .. "\n" .. mods
end

AutoTracker = { SelectedConnectorType = {} }
function AutoTracker:ReadU8() return 0 end
AutoTracker.ReadU16 = AutoTracker.ReadU8
AutoTracker.ReadU24 = AutoTracker.ReadU8
AutoTracker.ReadU32 = AutoTracker.ReadU8
function AutoTracker:ReadVariable() return nil end

local handlers = { clear = {}, item = {}, location = {}, scout = {}, bounced = {}, retrieved = {}, setReply = {} }
Archipelago = {
  PlayerNumber = -1,
  TeamNumber = -1,
  CheckedLocations = {},
  MissingLocations = {},
  ClientStatus = { UNKNOWN = 0, CONNECTED = 5, READY = 10, PLAYING = 20, GOAL = 30 },
}
function Archipelago:AddClearHandler(name, callback) named(handlers.clear, name, callback) return true end
function Archipelago:AddItemHandler(name, callback) named(handlers.item, name, callback) return true end
function Archipelago:AddLocationHandler(name, callback) named(handlers.location, name, callback) return true end
function Archipelago:AddScoutHandler(name, callback) named(handlers.scout, name, callback) return true end
function Archipelago:AddBouncedHandler(name, callback) named(handlers.bounced, name, callback) return true end
function Archipelago:AddRetrievedHandler(name, callback) named(handlers.retrieved, name, callback) return true end
function Archipelago:AddSetReplyHandler(name, callback) named(handlers.setReply, name, callback) return true end
function Archipelago:Get(keys) H.apGet(keys) return true end
function Archipelago:SetNotify(keys) H.apNotify(keys) return true end
-- This app only watches: it never sends checks, scouts or a goal for the player.
function Archipelago:LocationChecks() return false end
function Archipelago:LocationScouts() return false end
function Archipelago:StatusUpdate() return false end
function Archipelago:GetPlayerAlias(slot) return H.playerAlias(slot) end
function Archipelago:GetPlayerGame(slot) return H.playerGame(slot) end
function Archipelago:GetItemName(id) return H.itemName(id) end
function Archipelago:GetLocationName(id) return H.locationName(id) end

local function each(list, ...)
  for _, entry in ipairs(list) do try(entry.value, ...) end
end

-- Called by the page. Not part of PopTracker.
__pt = {}
function __pt.run(path)
  try(ScriptHost.LoadScript, ScriptHost, path)
end
function __pt.clear(info)
  Archipelago.PlayerNumber = info.player
  Archipelago.TeamNumber = info.team
  Archipelago.Seed = info.seed
  Archipelago.CheckedLocations = info.checked
  Archipelago.MissingLocations = info.missing
  each(handlers.clear, info.slotData)
end
function __pt.item(index, id, name, player) each(handlers.item, index, id, name, player) end
function __pt.location(id, name) each(handlers.location, id, name) end
function __pt.retrieved(key, value) each(handlers.retrieved, key, value) end
function __pt.setReply(key, value, old) each(handlers.setReply, key, value, old) end
function __pt.call(name, args)
  local f = _G
  for part in name:gmatch("[^%.]+") do
    if type(f) ~= "table" then f = nil break end
    f = f[part]
  end
  if type(f) ~= "function" then
    H.log("Missing rule function: " .. name, true)
    return 0
  end
  local result = try(f, table.unpack(args))
  if result == true or result == false or type(result) == "number" then return result end
  return 0
end
-- The sections of a location id, from the usual LOCATION_MAPPING of AP packs.
function __pt.locationSections(id)
  local found = {}
  local entry = type(LOCATION_MAPPING) == "table" and LOCATION_MAPPING[id] or nil
  if type(entry) ~= "table" then return found end
  for _, target in ipairs(entry) do
    local code = type(target) == "table" and target[1] or target
    if type(code) == "string" and code:sub(1, 1) == "@" then found[#found + 1] = code:sub(2) end
  end
  return found
end
function __pt.luaCount(code)
  local count = 0
  for _, id in ipairs(luaOrder) do count = count + provides(luaItems[id], code) end
  return count
end
function __pt.luaFind(code)
  for _, id in ipairs(luaOrder) do
    if canProvide(luaItems[id], code) then return id end
  end
  return -1
end
function __pt.luaView(id)
  local item = luaItems[id]
  return {
    name = tostring(item.Name or ""),
    icon = type(item.Icon) == "string" and item.Icon or "",
    mods = type(item.IconMods) == "string" and item.IconMods or "",
    badge = item.BadgeText ~= nil and tostring(item.BadgeText) or "",
    badgeColor = type(item.BadgeTextColor) == "string" and item.BadgeTextColor or "",
  }
end
function __pt.luaClick(id, button)
  local item = luaItems[id]
  if item.IgnoreUserInput then return end
  local f = button == "right" and item.OnRightClickFunc or item.OnLeftClickFunc
  if f then try(f, item) end
end
function __pt.changed(codes, sections, elapsed)
  for _, entry in ipairs(codeWatches) do
    local watch = entry.value
    for _, code in ipairs(codes) do
      if watch.code == "*" or watch.code == code then
        try(watch.callback, watch.code == "*" and code or watch.code)
        break
      end
    end
  end
  for _, section in ipairs(sections) do each(sectionHandlers, proxy("section", section)) end
  each(frameHandlers, elapsed)
end
`;
