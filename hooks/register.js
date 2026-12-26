// node_modules/@cmodjs/core/ids.js
var idText = /^\S{1,128}$/;
function idOf(name) {
  const is = (value) => typeof value === "string" && idText.test(value);
  return {
    is,
    parse: (value) => {
      if (!is(value))
        throw new Error(`${String(JSON.stringify(value))} is no ${name}: an id is 1 to 128 characters with no spaces.`);
      return value;
    }
  };
}
function serialOf(name) {
  const is = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  return {
    is,
    parse: (value) => {
      const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
      if (!is(number))
        throw new Error(`${String(JSON.stringify(value))} is no ${name}: it is a whole number from 0.`);
      return number;
    }
  };
}
var SessionId = idOf("SessionId");
var AgentId = idOf("AgentId");
var MessageId = idOf("MessageId");
var DeviceId = idOf("DeviceId");
var HarnessId = idOf("HarnessId");
var NativeId = idOf("NativeId");
function nativeOf(harness, session) {
  return { harness, id: NativeId.parse(session) };
}
var ProcessId = {
  is: (value) => typeof value === "string" && /^\d+@\S+$/.test(value) && value.length <= 128,
  parse(value) {
    if (!ProcessId.is(value))
      throw new Error(`${String(JSON.stringify(value))} is no ProcessId: it is <pid>@<startedAt>, such as 4242@2026-12-07T10:00:00.000Z.`);
    return value;
  },
  of: (pid, startedAt) => ProcessId.parse(`${pid}@${startedAt}`)
};
var Sequence = {
  is: (value) => typeof value === "string" && /^[^\s:]+:\d+$/.test(value) && value.length <= 128,
  parse(value) {
    if (!Sequence.is(value))
      throw new Error(`${String(JSON.stringify(value))} is no Sequence: it is <epoch>:<n>, such as k3x9:42.`);
    return value;
  },
  of: (epoch, count) => Sequence.parse(`${epoch}:${count}`),
  epochOf: (sequence) => sequence.slice(0, sequence.lastIndexOf(":")),
  countOf: (sequence) => Number(sequence.slice(sequence.lastIndexOf(":") + 1))
};
var MailId = serialOf("MailId");
var noSession = "";
var unsavedTask = "";

// node_modules/@cmodjs/core/hotkeys.js
var hotkeyName = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
var comboShape = /^(?:(?:ctrl|alt|shift|meta)\+){1,2}(?:[a-z0-9]|f(?:[1-9]|1[0-2])|tab|enter|escape|space|backspace|delete|up|down|left|right|home|end|pageup|pagedown|[`\-=[\]\\;',./])$/;
var order = ["ctrl", "alt", "shift", "meta"];
function isCombo(value) {
  if (typeof value !== "string" || !comboShape.test(value))
    return false;
  const modifiers = value.split("+").slice(0, -1);
  return modifiers.every((each, index) => index === 0 || order.indexOf(each) > order.indexOf(modifiers[index - 1]));
}
function checkHotkeys(name, hotkeys) {
  const combos = new Map;
  for (const [key, declared] of Object.entries(hotkeys)) {
    const at = `${name}: hotkeys.${key}`;
    if (!hotkeyName.test(key))
      throw new Error(`${at} is not a hotkey name. Use letters, digits, and _, starting with a letter.`);
    if (declared.title.trim() === "")
      throw new Error(`${at} needs a title, the label Settings shows beside its combo.`);
    if (declared.default === undefined)
      continue;
    if (!isCombo(declared.default))
      throw new Error(`${at} defaults to "${String(declared.default)}", which is not a combo. Give one or two of ctrl, alt, shift, meta in that order, then a key, such as "ctrl+q" or "ctrl+shift+k".`);
    const taken = combos.get(declared.default);
    if (taken !== undefined)
      throw new Error(`${at} defaults to ${declared.default}, which hotkeys.${taken} has too. Give each hotkey its own combo.`);
    combos.set(declared.default, key);
  }
  return hotkeys;
}

// node_modules/@cmodjs/core/utils/text.js
function listed(items) {
  if (items.length <= 1)
    return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
function firstLine(text) {
  return text.split(`
`).find((line) => line.trim() !== "")?.trim() ?? "";
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
function formatExit(code, reason) {
  const exit = code === null ? "was stopped by a signal" : `exited ${code}`;
  const clause = reason.trim().replace(/[.!?]+$/, "");
  return clause ? `${exit}: ${clause}` : exit;
}

// node_modules/@cmodjs/core/records.js
var settingTypes = ["string", "number", "boolean", "array", "object"];
var listPermissions = ["network", "run", "files", "config"];
var flagPermissions = ["conversation", "prompt", "model", "tasks", "tools", "approve"];
var permissionNames = [...listPermissions, ...flagPermissions];
var hostName = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/;
var programName = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
var releaseVersion = /^\d+\.\d+\.\d+$/;
var settingPath = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9_@-]+)*$/;
var listItemHint = {
  network: 'a host alone, such as "api.github.com", or a socket path, such as "/var/run/docker.sock"',
  run: `a program's command, such as "gh"`,
  files: 'a path that starts with ~/ or /, such as "~/.zshrc"',
  config: `a Claude Code setting's name, or a key path inside one, such as "cleanupPeriodDays" or "env.ANTHROPIC_BASE_URL"`
};
var pluginName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function xdgFolder(env, variable, underHome) {
  const base = env[variable];
  const home = env["HOME"];
  if (base)
    return `${base}/cmod`;
  if (!home)
    throw new Error(`Neither ${variable} nor HOME is set, so cmod has no folder there. Set HOME.`);
  return `${home}/${underHome}/cmod`;
}
function storeFolder(env) {
  return xdgFolder(env, "XDG_DATA_HOME", ".local/share");
}
var agentKeys = new Set(["name", "description", "roles", "model", "effort", "color", "tools", "metadata"]);
function recordPath(store, name) {
  return `${store}/records/${checkedName(name)}.json`;
}
function programPath(store, program, version) {
  return `${store}/bin/${checkedName(program)}/${version}/${program}`;
}
function linkedProgramPath(store, program, version) {
  return `${programPath(store, program, version)}.linked`;
}
async function programModifiedMs(modifiedMs, store, record) {
  if (record.program === null)
    return;
  const times = await Promise.all([programPath(store, record.program, record.version), linkedProgramPath(store, record.program, record.version)].map(modifiedMs));
  const found = times.filter((time) => time !== undefined);
  return found.length === 0 ? undefined : Math.max(...found);
}
function isProgramNewer(record, programModifiedMs) {
  return record.program !== null && (programModifiedMs === undefined || programModifiedMs > Date.parse(record.installedAt));
}
function heldCmodPath(store) {
  return `${store}/bin/cmod/held`;
}
async function readHeldCmodVersion(read, store) {
  const held = (await read(heldCmodPath(store)))?.split(`
`)[0] ?? "";
  return releaseVersion.test(held) ? held : undefined;
}
async function readCmodVersion(files, store) {
  if (!await files.exists(`${store}/programs/cmod`))
    return;
  const held = await readHeldCmodVersion(files.read, store);
  if (held !== undefined && await files.exists(programPath(store, "cmod", held)))
    return held;
  const newestFirst = (await files.list(`${store}/bin/cmod`)).filter((name) => releaseVersion.test(name)).toSorted((one, other) => isAtLeast(one, other) ? -1 : 1);
  for (const version of newestFirst)
    if (await files.exists(programPath(store, "cmod", version)) || await files.exists(linkedProgramPath(store, "cmod", version)))
      return version;
  return;
}
function dataFolder(store, name) {
  return `${store}/data/${checkedName(name)}`;
}
function sessionStatePath(data, session) {
  return `${data}/sessions/${session}.json`;
}
function cacheFolder(env, name) {
  return `${xdgFolder(env, "XDG_CACHE_HOME", ".cache")}/${checkedName(name)}`;
}
function configFolder(env, name) {
  const configRoot = env["CLAUDE_CONFIG_DIR"];
  const home = env["HOME"];
  if (configRoot)
    return `${configRoot}/cmods/${checkedName(name)}`;
  if (!home)
    throw new Error(`Neither CLAUDE_CONFIG_DIR nor HOME is set, so ${name} has no config folder. Set HOME.`);
  return `${home}/.claude/cmods/${checkedName(name)}`;
}
function configFolders(env, name, root) {
  return [
    { tier: "system", folder: configFolder(env, name) },
    { tier: "project", folder: projectConfigFolder(root, name) }
  ];
}
function projectConfigFolder(root, name) {
  return `${root}/.claude/cmods/${checkedName(name)}`;
}
function checkedName(name) {
  if (!pluginName.test(name) || name.includes("..")) {
    throw new Error(`"${name}" is not a plugin name: use letters, digits, ".", "_", and "-", starting with a letter or digit.`);
  }
  return name;
}
async function readRecord(read, store, name) {
  const path = recordPath(store, name);
  const text = await read(path);
  if (text === undefined)
    return;
  return parseRecord(text, path);
}
function parseRecord(text, path) {
  const fix = `Delete ${path} and run cmod setup on the plugin again.`;
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). ${fix}`);
  }
  if (!isObject(value))
    throw new Error(`${path} is not a cmod install record. ${fix}`);
  for (const key of ["name", "version", "root", "installedAt", "scriptsSha256"]) {
    if (typeof value[key] !== "string")
      throw new Error(`${path} has no "${key}" text. ${fix}`);
  }
  const uninstall = value["uninstall"];
  if (uninstall !== null && typeof uninstall !== "string")
    throw new Error(`${path} has an "uninstall" that is neither a path nor null. ${fix}`);
  const program = value["program"];
  if (program !== null && typeof program !== "string")
    throw new Error(`${path} has a "program" that is neither a command name nor null. ${fix}`);
  const harness = value["harness"] ?? null;
  if (harness !== null && typeof harness !== "string")
    throw new Error(`${path} has a "harness" that is neither a harness's name nor null. ${fix}`);
  const keys = value["keys"] ?? {};
  if (!isObject(keys) || Object.values(keys).some((command) => typeof command !== "string"))
    throw new Error(`${path} has "keys" that are not key bindings. ${fix}`);
  const permissions = value["permissions"] ?? null;
  if (permissions !== null && !isTextList(permissions))
    throw new Error(`${path} has "permissions" that are not a list of permissions. ${fix}`);
  const grantedOnUpdate = value["grantedOnUpdate"] ?? [];
  if (!isTextList(grantedOnUpdate))
    throw new Error(`${path} has a "grantedOnUpdate" that is not a list of permissions. ${fix}`);
  const installedBy = value["installedBy"] ?? null;
  if (installedBy !== null && !(isObject(installedBy) && (installedBy["session"] === null || typeof installedBy["session"] === "string") && typeof installedBy["pid"] === "number"))
    throw new Error(`${path} has an "installedBy" that names no session and process. ${fix}`);
  return {
    name: value["name"],
    version: value["version"],
    root: value["root"],
    installedAt: value["installedAt"],
    scriptsSha256: value["scriptsSha256"],
    uninstall,
    program,
    harness,
    keys,
    permissions,
    grantedOnUpdate,
    installedBy
  };
}
function readSteps(pkg) {
  if (pkg === undefined)
    return;
  if (!isObject(pkg))
    throw new Error("package.json is not a JSON object.");
  const steps = pkg["cmod"];
  if (steps === undefined)
    return;
  if (!isObject(steps))
    throw new Error('package.json has a "cmod" key that is not an object. Write "cmod": { "install": "./setup/install.sh", "uninstall": "./setup/uninstall.sh" }.');
  const program = steps["program"];
  if (program !== undefined && (typeof program !== "string" || !pluginName.test(program)))
    throw new Error(`package.json "cmod.program" must be the program's command, such as "hello".`);
  const harness = steps["harness"];
  if (harness !== undefined && (typeof harness !== "string" || !pluginName.test(harness)))
    throw new Error(`package.json "cmod.harness" must be the name of the harness the mod's program adapts, such as "claude-code".`);
  if (harness !== undefined && program === undefined)
    throw new Error(`package.json "cmod.harness" names the harness the mod's program adapts, so it goes with "cmod.program".`);
  const approve = steps["approve"];
  if (approve !== undefined && approve !== true)
    throw new Error(`package.json "cmod.approve" is ${JSON.stringify(approve)}. Write "approve": true, or leave it out.`);
  const permissions = readPermissions(steps);
  return {
    ...readCommand(steps, "install"),
    ...readCommand(steps, "uninstall"),
    ...program === undefined ? {} : { program },
    ...harness === undefined ? {} : { harness },
    ...readHotkeys(steps["hotkeys"]),
    ...readAgentSettings(steps["agentSettings"]),
    ...approve === true || permissions.includes("approve") ? { approve: true } : {},
    ...permissions.length === 0 ? {} : { permissions }
  };
}
function readPermissions(steps) {
  const declared = steps["permissions"];
  if (declared === undefined)
    return [];
  const at = 'package.json "cmod.permissions"';
  if (!isObject(declared))
    throw new Error(`${at} must be an object, such as { "network": ["api.github.com"], "prompt": true }.`);
  const items = [];
  for (const [name, value] of Object.entries(declared)) {
    if (!permissionNames.includes(name))
      throw new Error(`${at} names "${name}", which is not a permission. Use ${listed(permissionNames.map((each) => `"${each}"`))}.`);
    if (flagPermissions.includes(name)) {
      if (value !== true)
        throw new Error(`${at} sets "${name}" to ${JSON.stringify(value)}. Write "${name}": true, or leave it out.`);
      items.push(name);
      continue;
    }
    if (name === "run" && value === "*") {
      items.push("run:*");
      continue;
    }
    const example = { network: '["api.github.com"]', run: '["gh"], or "*" for any program', files: '["~/.zshrc"]', config: '["cleanupPeriodDays"]' }[name];
    if (!Array.isArray(value) || value.length === 0 || !value.every((each) => typeof each === "string"))
      throw new Error(`${at} sets "${name}" to ${JSON.stringify(value)}. Write a list, such as "${name}": ${example}.`);
    for (const each of value) {
      const isPath = /^(~\/|\/)/.test(each) && !each.split("/").includes("..");
      const isValid = { network: hostName.test(each) || isPath, run: programName.test(each), files: isPath, config: settingPath.test(each) }[name];
      if (isValid !== true)
        throw new Error(`${at} lists "${each}" under "${name}". Write ${listItemHint[name]}.`);
      items.push(`${name}:${each}`);
    }
  }
  return items;
}
var installFix = "Install it in Plugins.";
var secretFix = "Set it in /config, where Claude Code keeps it in your keychain.";
var pendingStepsMethod = "cmod:pendingSteps";
var hookTimesMethod = "cmod:hookTimes";
var finishStepsMethod = "cmod:finishSteps";
function instanceFolder(store, mod) {
  return `${store}/instances/${checkedName(mod)}`;
}
function instancePath(store, mod, executable, session) {
  return `${instanceFolder(store, mod)}/${executable}${session === undefined ? "" : `@${checkedName(session)}`}.json`;
}
function developmentPath(store, session) {
  return `${store}/development/${checkedName(session)}.json`;
}
function developmentProgramPath(store, session, program) {
  return `${store}/development/${checkedName(session)}/programs/${checkedName(program)}`;
}
var processTypes = ["Interactive", "Background"];
var interfaceName = /^[a-z0-9][\w.-]*\/[A-Z]\w*$/;
function serviceFolder(store, mod) {
  return `${store}/services/${checkedName(mod)}`;
}
function preferencesPath(store) {
  return `${store}/preferences.json`;
}
function devicePath(store) {
  return `${store}/device.json`;
}
var preferenceKeys = ["showsInstalledModErrors", "servesTailnet", "servesApi", "roundsBarEnds"];
function parsePreferences(value, path) {
  if (value !== undefined && (!isObject(value) || preferenceKeys.some((key) => value[key] !== undefined && typeof value[key] !== "boolean")))
    throw new Error(`${path} is not a map of cmod's preferences to true or false. Delete it, and cmod uses its defaults.`);
  const saved = isObject(value) ? value : {};
  const until = saved["profileServeUntil"];
  return { showsInstalledModErrors: saved["showsInstalledModErrors"] === true, servesTailnet: saved["servesTailnet"] !== false, servesApi: saved["servesApi"] === true, roundsBarEnds: saved["roundsBarEnds"] === true, ...typeof until === "string" && !Number.isNaN(Date.parse(until)) ? { profileServeUntil: until } : {} };
}
var nerdFontTerminals = ["herdr", "ghostty", "WezTerm"];
function isNerdFontTerminal({ program, ...set }) {
  return nerdFontTerminals.includes(program ?? "") || Object.values(set).some((value) => (value ?? "") !== "");
}
function browserCommand(env, href) {
  if (env.browser === "true")
    return;
  if (env.browser)
    return ["sh", "-c", '"$0" "$1" >/dev/null 2>&1 &', env.browser, href];
  if (env.sshConnection)
    return;
  if (env.os === "darwin")
    return ["open", href];
  return env.display || env.waylandDisplay ? ["xdg-open", href] : undefined;
}
function readHotkeys(hotkeys) {
  if (hotkeys === undefined)
    return {};
  const fix = "cmod check writes it from the hotkeys defineMod declares, so run cmod check.";
  if (!isObject(hotkeys) || !Object.values(hotkeys).every((each) => isObject(each) && typeof each["title"] === "string" && (each["default"] === undefined || typeof each["default"] === "string")))
    throw new Error(`package.json "cmod.hotkeys" is not a map of hotkeys to their title and optional default combo. ${fix}`);
  return { hotkeys: checkHotkeys('package.json "cmod"', hotkeys) };
}
function readAgentSettings(declared) {
  if (declared === undefined)
    return {};
  const example = 'such as "agentSettings": { "history": { "type": "string", "enum": ["linear", "branched"] } }';
  if (!isObject(declared))
    throw new Error(`package.json "cmod.agentSettings" must be an object of settings, ${example}.`);
  for (const [key, setting] of Object.entries(declared)) {
    if (agentKeys.has(key))
      throw new Error(`package.json "cmod.agentSettings" declares ${key}, which every agent already has. Rename it.`);
    if (!isObject(setting) || !settingTypes.includes(setting["type"]))
      throw new Error(`package.json "cmod.agentSettings.${key}" needs a type, one of ${settingTypes.join(", ")}, ${example}.`);
  }
  return { agentSettings: declared };
}
var coreVersion = "35.3.1";
var oldestCmodVersion = "20.13.0";
function hotkeyCommand(mod, hotkey) {
  return `${mod}--${hotkey}`;
}
function boundCombos(keybindings) {
  const blocks = isObject(keybindings) && Array.isArray(keybindings["bindings"]) ? keybindings["bindings"] : [];
  const combos = new Map;
  for (const block of blocks) {
    if (!isObject(block) || block["context"] !== "Chat" || !isObject(block["bindings"]))
      continue;
    for (const [combo, action] of Object.entries(block["bindings"]))
      if (typeof action === "string" && action.startsWith("command:"))
        combos.set(action.slice("command:".length), combo);
  }
  return combos;
}
function readCommand(steps, key) {
  const command = steps[key];
  if (command === undefined)
    return {};
  if (typeof command !== "string" || command.trim() === "")
    throw new Error(`package.json "cmod.${key}" must be a command, such as "./setup/${key}.sh".`);
  if (/[\n\t]/.test(command))
    throw new Error(`package.json "cmod.${key}" holds a line break or a tab. Write one command, such as "./setup/${key}.sh".`);
  const atRoot = scriptPaths(command).find((path) => folderOf(path) === ".");
  if (atRoot !== undefined)
    throw new Error(`package.json "cmod.${key}" names ${atRoot}, a script at the plugin root. Move it into a folder, such as ./setup/${key}.sh: cmod runs the steps again whenever anything in a script's folder changes.`);
  return { [key]: command };
}
function scriptPaths(command) {
  const words = command.split(/[\s;&|()<>]+/).map((word) => word.replace(/^['"]|['"]$/g, "")).filter((word) => word.includes("/") && !word.startsWith("-") && !word.startsWith("/") && !word.startsWith("~") && !word.startsWith("$") && !word.includes("=") && !word.split("/").includes(".."));
  return [...new Set(words)];
}
function folderOf(path) {
  return path.slice(0, path.lastIndexOf("/"));
}
async function scriptsSha256(steps, files) {
  const folders = new Set;
  for (const key of ["install", "uninstall"]) {
    const command = steps[key];
    if (command === undefined)
      continue;
    const scriptFolders = [];
    for (const path of scriptPaths(command)) {
      if (await files.read(path) !== undefined)
        scriptFolders.push(folderOf(path));
    }
    if (scriptFolders.length === 0)
      throw new Error(`package.json "cmod.${key}" runs "${command}", which names no script file in the mod, so cmod cannot tell when what it runs changes. Put the commands in a script, such as ./setup/${key}.sh.`);
    for (const folder of scriptFolders)
      folders.add(folder);
  }
  let text = [
    steps.install ?? "",
    steps.uninstall ?? "",
    steps.program ?? "",
    ...steps.hotkeys === undefined ? [] : [JSON.stringify(Object.entries(steps.hotkeys).sort())],
    ...steps.permissions === undefined ? [] : [JSON.stringify([...steps.permissions].sort())]
  ].join("\x00");
  for (const folder of [...folders].sort()) {
    for (const name of (await files.list(folder)).sort()) {
      const path = `${folder}/${name}`;
      const content = await files.read(path);
      if (content === undefined)
        throw new Error(`${path} links to a folder or to nothing, so cmod cannot tell when it changes. Point the link at a file, or delete it.`);
      text += `\x00${path}\x00${content}`;
    }
  }
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(new TextEncoder().encode(text)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function parseEvent(line) {
  const progress = /^progress (\d+) (\d+)(?: (.*))?$/.exec(line);
  if (progress !== null)
    return { type: "progress", done: Number(progress[1]), total: Number(progress[2]), label: progress[3] ?? "" };
  const consent = /^needs-consent (\S+)\t([^\t]*)\t([^\t]*)(?:\t(.*))?$/.exec(line);
  if (consent !== null) {
    const [hotkeys = "", ...permissions] = (consent[4] ?? "").split("\t");
    return { type: "needs-consent", sha256: consent[1], install: consent[2], uninstall: consent[3], hotkeys, permissions: permissions.filter((item) => item !== "") };
  }
  const done = /^done (\S+)(?: (\S+))?$/.exec(line);
  if (done !== null)
    return { type: "done", name: done[1], ...done[2] === undefined ? {} : { version: done[2] } };
  const missing = /^missing (\S+)$/.exec(line);
  if (missing !== null)
    return { type: "missing", name: missing[1] };
  const failed = /^failed (-?\d+)(?:\t(.*))?$/.exec(line);
  if (failed !== null)
    return { type: "failed", code: Number(failed[1]), message: failed[2] ?? "" };
  const retries = /^retries (changed|later)$/.exec(line);
  if (retries !== null)
    return { type: "retries", when: retries[1] };
  return { type: "log", text: line.replace(/^log /, "") };
}
function isAtLeast(version, minimum) {
  const parts = version.split(".").map(Number);
  const least = minimum.split(".").map(Number);
  for (let index = 0;index < Math.max(parts.length, least.length); index += 1) {
    const difference = (parts[index] ?? 0) - (least[index] ?? 0);
    if (difference !== 0)
      return difference > 0;
  }
  return true;
}
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var claudeCodeHarness = HarnessId.parse("claude-code");
var modNamePattern = /^[a-z][a-z0-9-]*$/;
var metadataLimit = 262144;
var mailTag = "cmod-message";
var settingCommands = { color: "color" };
var chosenSettings = ["title", "model", "effort", "agentType"];
var textSettings = [...chosenSettings, ...Object.keys(settingCommands), "profile"];
function updateOf(input) {
  if (!isObject(input))
    throw new Error("update takes { title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl }.");
  const named = [...textSettings, "metadata", "pinned", "resting", "repositoryUrl", "parent"];
  const unknown = Object.keys(input).filter((key) => !named.includes(key));
  if (unknown.length > 0)
    throw new Error(`update takes title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl, and parent, not ${unknown.join(", ")}.`);
  if (input["parent"] !== undefined && input["parent"] !== null)
    throw new Error("update takes parent as null, to clear it: a session cannot get a new parent.");
  for (const mark of ["pinned", "resting"])
    if (input[mark] !== undefined && typeof input[mark] !== "boolean")
      throw new Error(`update takes ${mark} as true or false.`);
  if (input["repositoryUrl"] !== undefined && input["repositoryUrl"] !== null && (typeof input["repositoryUrl"] !== "string" || input["repositoryUrl"].trim() === ""))
    throw new Error("update takes repositoryUrl as text, or null to clear a key the folder no longer names.");
  for (const key of textSettings) {
    const value = input[key];
    if (value !== undefined && (typeof value !== "string" || value.trim() === ""))
      throw new Error(`update takes ${key} as text.`);
  }
  if (Object.values(input).every((value) => value === undefined))
    throw new Error("update needs a change: title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl, or parent.");
  return input;
}
var cmodPluginName = "cmod";
function withMetadataEntry(metadata, name, value) {
  if (!modNamePattern.test(name))
    throw new Error(`"${name}" is not a mod name: use lowercase letters, digits, and "-", starting with a letter.`);
  if (value === undefined)
    throw new Error(`the metadata of ${name} takes a JSON value, or null to remove it.`);
  const others = Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== name));
  const changed = value === null ? others : { ...others, [name]: JSON.parse(JSON.stringify(value)) };
  const bytes = new TextEncoder().encode(JSON.stringify(changed)).length;
  if (bytes > metadataLimit)
    throw new Error(`a session's metadata holds at most ${metadataLimit} bytes of JSON, and this change makes it ${bytes} bytes.`);
  return changed;
}
function isTextList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

// node_modules/@cmodjs/core/runtime/deadline.js
var longestMs = 600000;
var callDeadline = { ms: 30000 };
var listenerMs = 1e4;
var hookMs = 1e4;

class PassedTimeout extends Error {
}
var timers = globalThis;
function listenerOf(name, method, args) {
  const hasMatcher = typeof args[1] === "function";
  const listener = hasMatcher ? args[1] : args[0];
  const options = (hasMatcher ? args[2] : args[1]) ?? {};
  if (typeof listener !== "function")
    throw new Error(`${name}: ${method} takes a listener, or a matcher and then a listener.`);
  const { timeoutMs, onFailure } = options;
  if (timeoutMs !== undefined && (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > longestMs))
    throw new Error(`${name}: ${method}'s timeoutMs is ${String(timeoutMs)}. Give a whole number of milliseconds above 0 and at most ${longestMs}.`);
  if (onFailure !== undefined && onFailure !== "pass" && onFailure !== "refuse")
    throw new Error(`${name}: ${method}'s onFailure is ${String(onFailure)}. Give 'pass' or 'refuse'.`);
  return { matcher: hasMatcher ? args[0] : undefined, listener, options };
}
async function withinTime(clock, method, { timeoutMs = listenerMs }, cancel, run) {
  const controller = new AbortController;
  const deadline = await clock.now() + timeoutMs;
  cancel.throwIfAborted();
  let timer;
  let cancelled = () => {
    return;
  };
  const passed = new Promise((_resolve, reject) => {
    timer = timers.setTimeout(() => {
      controller.abort();
      reject(new PassedTimeout(`${method} passed its ${timeoutMs / 1000} s timeout`));
    }, timeoutMs);
    cancelled = () => reject(cancel.reason);
    cancel.addEventListener("abort", cancelled, { once: true });
  });
  try {
    return await Promise.race([Promise.resolve().then(() => run({ deadline, signal: AbortSignal.any([controller.signal, cancel]) })), passed]);
  } finally {
    timers.clearTimeout(timer);
    cancel.removeEventListener("abort", cancelled);
  }
}
var abortGraceMs = 1000;
function settledAfterAbort(work, signal) {
  if (signal === undefined)
    return work;
  return new Promise((resolve, reject) => {
    let timer;
    const giveUp = () => void (timer = timers.setTimeout(() => reject(signal.reason), abortGraceMs));
    if (signal.aborted)
      giveUp();
    else
      signal.addEventListener("abort", giveUp, { once: true });
    work.then(resolve, reject).finally(() => {
      timers.clearTimeout(timer);
      signal.removeEventListener("abort", giveUp);
    });
  });
}
function beforeDeadline(clock, { ms, job }, call, run) {
  const passed = new AbortController;
  return new Promise((resolve, reject) => {
    const deadline = job === undefined ? `its ${ms / 1000} s deadline` : `the ${ms / 1000} s deadline of ${job}`;
    const timer = clock.after(ms, () => {
      const error = new Error(`${call} passed ${deadline}`);
      reject(error);
      passed.abort(error);
    });
    run(passed.signal).then((value) => {
      timer.cancel();
      resolve(value);
    }, (error) => {
      timer.cancel();
      reject(error);
    });
  });
}

// node_modules/@cmodjs/core/runtime/holds.js
var longHoldMs = 200;
function heldFor(ui, mod, label, run) {
  const started = performance.now();
  try {
    return run();
  } finally {
    const held = performance.now() - started;
    if (held > longHoldMs)
      ui.warn(`held:${label}`, `${mod}: ${label} took ${Math.round(held)} ms, any wait for a busy processor included, and every mod's hooks in this session waited. This time does not show that the mod is slow. To find out, run this work alone on every input this session gave it, with the data the mod holds, and measure its processor time.`);
  }
}

// node_modules/@cmodjs/core/utils/paths.js
import { basename, dirname, resolve } from "./cmod-vendor.js";
var missingPath = /(?:^|: )(?:ENOENT|ENOTDIR)\b/;
function isMissing(error) {
  return missingPath.test(messageOf(error));
}
function ifMissing(value) {
  return (error) => {
    if (isMissing(error))
      return value;
    throw error;
  };
}
var homePrefix = /^(~|\$HOME|\$CLAUDE_CONFIG_DIR)(?=\/|$)/;
function expandHome(path, home, configRoot = `${home}/.claude`) {
  const prefix = homePrefix.exec(path)?.[0];
  if (prefix === undefined)
    return path;
  return `${prefix === "$CLAUDE_CONFIG_DIR" ? configRoot : home}${path.slice(prefix.length)}`;
}
function relativePath(base, path) {
  if (path === base)
    return "";
  const prefix = base === "/" ? "/" : `${base}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
}

// node_modules/@cmodjs/core/runtime/announce.js
var announcementMs = 1e4;
async function announcementOf(claude, plugin, added, openSettings) {
  const manifest = jsonOf(await claude.fs.read(`${plugin.root}/.claude-plugin/plugin.json`).catch(ifMissing(undefined)));
  const { program, hotkeys } = plugin.steps;
  const rules = (await claude.fs.list(`${plugin.root}/rules`).catch(ifMissing([]))).filter((entry) => entry.kind === "file" && entry.name.endsWith(".md")).map((entry) => entry.name.slice(0, -".md".length)).toSorted();
  const lines = [
    isObject(manifest) && typeof manifest["description"] === "string" ? manifest["description"] : undefined,
    added.length > 0 ? `Adds ${listed(added)}.` : undefined,
    rules.length > 0 ? `Adds ${rules.length} ${rules.length === 1 ? "rule" : "rules"}: ${listed(rules)}.` : undefined,
    program === undefined ? undefined : `Installed the ${program} program.`,
    ...Object.values(hotkeys ?? {}).flatMap(({ title, default: combo }) => combo === undefined ? [] : [`Binds ${combo} to ${title}.`])
  ].filter((line) => line !== undefined);
  return { message: "Installed", ...lines.length === 0 ? {} : { description: lines.join(`
`) }, action: { label: "Settings", onClick: () => openSettings() } };
}
function jsonOf(text) {
  try {
    return text === undefined ? undefined : JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError)
      return;
    throw error;
  }
}

// node_modules/@cmodjs/core/runtime/bound.js
var current;
var chains;
function bind(imports) {
  current = imports;
  chains?.enter(imports);
}
function bound() {
  const imports = chains?.get() ?? current;
  if (imports === undefined)
    throw new Error("A mod's imports work once its setup runs. Call them from setup or from a hook, never at the top of a module.");
  return imports;
}

// node_modules/@cmodjs/core/runtime/hook-times.js
var times = new Map;
function hookTimes() {
  return Object.fromEntries([...times].map(([event, time]) => [event, { ...time }]));
}
async function recordHook(event, now, run) {
  const time = times.get(event) ?? { calls: 0, ownMs: 0, chainMs: 0 };
  times.set(event, time);
  const started = now();
  let chained = 0;
  try {
    return await run((chain) => new Proxy(chain, {
      async apply(target, _this, args) {
        const begun = now();
        try {
          return await target(...args);
        } finally {
          chained += now() - begun;
        }
      }
    }));
  } finally {
    time.calls += 1;
    time.chainMs += chained;
    time.ownMs += now() - started - chained;
  }
}

// node_modules/@cmodjs/core/runtime/dependencies.js
var loadedMethod = "cmod:isLoaded";
async function answerCall(name, api, e) {
  const method = Object.hasOwn(api, e.method) ? api[e.method] : undefined;
  if (method === undefined)
    return { deny: noMethod(name, e.method) };
  try {
    return { value: await method(e.input) };
  } catch (error) {
    return { deny: `${name}: ${messageOf(error)}` };
  }
}
function dependencyCalls(claude, within) {
  const methodsOf = (to) => new Proxy({}, { get: (_methods, method) => typeof method === "string" && method !== "then" ? (input) => within(`mod.dependencies.${to}.${method}`, whileInstalling(to, () => claude.cmod.call({ to, method, input }), claude.clock.after, callDeadline.ms)) : undefined });
  return new Proxy({}, { get: (_dependencies, to) => typeof to === "string" && to !== "then" ? methodsOf(to) : undefined });
}
function withBareRefusals(claude) {
  const prefix = `${claude.plugin.name}: $.cmod.call: `;
  const call = (input) => claude.cmod.call(input).catch((error) => {
    const message = messageOf(error);
    throw message.startsWith(prefix) ? new Error(message.slice(prefix.length), { cause: error }) : error;
  });
  return { ...claude, cmod: { call } };
}
function timingCalls(claude) {
  const call = async (input) => {
    const start = performance.now();
    try {
      return await claude.cmod.call(input);
    } finally {
      claude.ui.log(`${claude.plugin.name}: cmod.call ${input.to}.${input.method} took ${Math.round(performance.now() - start)} ms`, { to: "debug" });
    }
  };
  return { ...claude, cmod: { call } };
}
function answeringOwnCalls(claude, router) {
  const name = claude.plugin.name;
  const call = async (input) => {
    if (input.to !== name)
      return claude.cmod.call(input);
    const answer = await router.dispatch("cmod.call", { ...input, caller: name }, async () => ({ deny: noMethod(name, input.method) }));
    if (answer.deny !== undefined)
      throw new Error(answer.deny);
    return answer.value;
  };
  return { ...claude, cmod: { call } };
}
function noMethod(name, method) {
  return `${name} has no method ${method}.`;
}
function isNoMethod(name, method, error) {
  return messageOf(error).endsWith(noMethod(name, method));
}
var installingText = " is installing. Try again when it's ready.";
function stillInstalling(name) {
  return `${name}${installingText}`;
}
function isStillInstalling(name, error) {
  return messageOf(error).endsWith(stillInstalling(name));
}
function whileCmodInstalls(call, after, givesUpMs) {
  return whileInstalling(cmodPluginName, call, after, givesUpMs);
}
async function whileInstalling(to, call, after, givesUpMs) {
  for (let waited = 0;; waited += installRetryMs) {
    try {
      return await call();
    } catch (error) {
      if (!isStillInstalling(to, error) || waited >= givesUpMs)
        throw error;
      await new Promise((resolve) => after(installRetryMs, resolve));
    }
  }
}
var installRetryMs = 1000;
function didNotAnswer(name) {
  return `${name} did not answer in time, so Claude Code went on without it.`;
}
var overranHook = `it ran past the ${hookMs / 1000} s Claude Code gives a hook`;
function isUnanswered(error) {
  const refusals = [stillInstalling(""), didNotAnswer(""), `: ${overranHook}`];
  for (let cause = error;cause !== undefined; cause = cause instanceof Error ? cause.cause : undefined) {
    const message = messageOf(cause);
    if (refusals.some((refusal) => message.endsWith(refusal)))
      return true;
  }
  return false;
}

// node_modules/@cmodjs/core/runtime/engine.js
var engines = new WeakMap;
function keepEngine(mod, engine) {
  engines.set(mod, engine);
}
function engineOf(mod) {
  const engine = engines.get(mod);
  if (engine === undefined)
    throw new Error("This mod has not started, so it reaches no Claude Code calls yet.");
  return engine;
}

// node_modules/@cmodjs/core/utils/parse-shell.js
import { basename as basename2, parse } from "./cmod-vendor.js";
var markerPattern = /\u0001(\d+)\u0001/g;
var descriptorPattern = /[0-9]+(?=[<>])/y;
var assignmentPattern = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;
var dynamicPattern = /[$`]/;
var homePrefix2 = /^\$HOME(?=\/|$)/;
var clusterPattern = /^-[A-Za-z0-9]{2,}$/;
var separators = ";&|()<>";
var redirectOperators = new Set([">", ">>", ">|", "&>", "&>>", ">&", "<", "<>", "<&", "<<<"]);
var writeRedirects = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);
var sequenceOperators = new Set([";", "&", "&&", "||", "|", "|&"]);
var casePatternStarts = new Set([";;", ";&", ";;&"]);
var reservedWords = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "esac", "{", "}", "!"]);
var shells = new Set(["sh", "bash", "zsh"]);
var findActions = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
var gitValuedOptions = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"]);
var nonGetoptPrograms = new Set([
  "find",
  "java",
  "javac",
  "go",
  "gcc",
  "g++",
  "clang",
  "clang++",
  "swift",
  "swiftc",
  "xcodebuild",
  "xcrun",
  "ffmpeg",
  "ffprobe",
  "openssl",
  "plutil",
  "defaults",
  "security",
  "codesign"
]);
var grep = {
  valued: "efmABCdD",
  longValued: ["--regexp", "--file", "--max-count", "--after-context", "--before-context", "--context", "--directories", "--devices", "--binary-files", "--label", "--include", "--exclude", "--exclude-dir", "--exclude-from"],
  scriptOptions: ["-e", "-f", "--regexp", "--file"]
};
var awk = {
  valued: "fFvi",
  longValued: ["--file", "--field-separator", "--assign", "--include", "--source"],
  scriptOptions: ["-f", "--file", "--source"],
  takesAssignments: true,
  inPlaceOptions: ["-i", "--include"]
};
var sed = {
  valued: "efl",
  optional: "iI",
  longValued: ["--expression", "--file", "--line-length"],
  scriptOptions: ["-e", "-f", "--expression", "--file"],
  inPlaceOptions: ["-i", "-I", "--in-place"]
};
var perl = {
  valued: "eEIMmF",
  optional: "ixdDC",
  scriptOptions: ["-e", "-E"],
  inPlaceOptions: ["-i"]
};
var fileWriters = new Map([
  ["tee", {}],
  ["rm", {}],
  ["touch", { valued: "drt", longValued: ["--date", "--reference", "--time"] }],
  ["truncate", { valued: "sr", longValued: ["--size", "--reference"] }]
]);
var copyTarget = { valued: "tS", longValued: ["--target-directory", "--suffix"], targetOptions: ["-t", "--target-directory"] };
var copyPrograms = new Map([
  ["cp", { ...copyTarget, sources: "reads" }],
  ["mv", { ...copyTarget, sources: "writes" }],
  ["ln", { ...copyTarget, sources: undefined, linksHere: true }],
  ["rsync", {
    valued: "efBTM",
    longValued: [
      "--rsh",
      "--rsync-path",
      "--filter",
      "--exclude",
      "--include",
      "--exclude-from",
      "--include-from",
      "--files-from",
      "--temp-dir",
      "--compare-dest",
      "--copy-dest",
      "--link-dest",
      "--backup-dir",
      "--suffix",
      "--chmod",
      "--chown",
      "--usermap",
      "--groupmap",
      "--timeout",
      "--contimeout",
      "--bwlimit",
      "--log-file",
      "--log-file-format",
      "--out-format",
      "--password-file",
      "--port",
      "--sockopts",
      "--max-size",
      "--min-size",
      "--max-delete",
      "--partial-dir",
      "--block-size",
      "--modify-window",
      "--iconv",
      "--checksum-choice",
      "--compress-choice",
      "--compress-level",
      "--remote-option",
      "--info",
      "--debug",
      "--address",
      "--write-batch",
      "--only-write-batch",
      "--read-batch",
      "--protocol",
      "--skip-compress"
    ],
    sources: "reads",
    skipsRemote: true
  }]
]);
var fetchers = new Map([
  ["curl", {
    valued: "AbcCdDeEFHKmoPQrTtuUwxXyYz",
    longValued: [
      "--url",
      "--data",
      "--data-raw",
      "--data-binary",
      "--data-urlencode",
      "--data-ascii",
      "--json",
      "--form",
      "--form-string",
      "--header",
      "--proxy-header",
      "--user",
      "--user-agent",
      "--referer",
      "--output",
      "--output-dir",
      "--cookie",
      "--cookie-jar",
      "--request",
      "--proxy",
      "--proxy-user",
      "--preproxy",
      "--noproxy",
      "--max-time",
      "--connect-timeout",
      "--retry",
      "--retry-delay",
      "--retry-max-time",
      "--range",
      "--continue-at",
      "--upload-file",
      "--write-out",
      "--cert",
      "--cert-type",
      "--key",
      "--key-type",
      "--cacert",
      "--capath",
      "--ciphers",
      "--config",
      "--dump-header",
      "--interface",
      "--limit-rate",
      "--max-filesize",
      "--max-redirs",
      "--resolve",
      "--connect-to",
      "--oauth2-bearer",
      "--aws-sigv4",
      "--unix-socket",
      "--abstract-unix-socket",
      "--variable",
      "--url-query",
      "--trace",
      "--trace-ascii",
      "--stderr",
      "--keepalive-time",
      "--local-port",
      "--dns-servers",
      "--doh-url",
      "--quote",
      "--telnet-option",
      "--time-cond",
      "--speed-limit",
      "--speed-time",
      "--etag-save",
      "--etag-compare",
      "--hsts",
      "--alt-svc",
      "--mail-from",
      "--mail-rcpt",
      "--mail-auth",
      "--pass",
      "--proto",
      "--proto-redir",
      "--pubkey",
      "--socks4",
      "--socks4a",
      "--socks5",
      "--socks5-hostname"
    ]
  }],
  ["wget", {
    valued: "aoeiBtOTwQPlARDIXU",
    longValued: [
      "--output-file",
      "--append-output",
      "--execute",
      "--input-file",
      "--base",
      "--tries",
      "--output-document",
      "--timeout",
      "--dns-timeout",
      "--connect-timeout",
      "--read-timeout",
      "--wait",
      "--waitretry",
      "--quota",
      "--limit-rate",
      "--directory-prefix",
      "--level",
      "--accept",
      "--reject",
      "--domains",
      "--exclude-domains",
      "--include-directories",
      "--exclude-directories",
      "--user-agent",
      "--header",
      "--user",
      "--password",
      "--http-user",
      "--http-password",
      "--post-data",
      "--post-file",
      "--body-data",
      "--body-file",
      "--method",
      "--referer",
      "--load-cookies",
      "--save-cookies",
      "--certificate",
      "--private-key",
      "--ca-certificate",
      "--ca-directory",
      "--bind-address",
      "--cut-dirs",
      "--default-page",
      "--restrict-file-names",
      "--local-encoding",
      "--remote-encoding"
    ]
  }]
]);
var su = { valued: "cgGsw", longValued: ["--command", "--session-command", "--group", "--supp-group", "--shell", "--whitelist-environment"] };
var suCodeOptions = ["-c", "--command", "--session-command"];
var fileReaders = new Map([
  ["cat", {}],
  ["head", { valued: "nc", longValued: ["--lines", "--bytes"] }],
  ["tail", { valued: "ncbs", longValued: ["--lines", "--bytes", "--pid", "--sleep-interval", "--max-unchanged-stats"] }],
  ["less", { valued: "bhjkoOpPtTxyz" }],
  ["grep", grep],
  ["egrep", grep],
  ["fgrep", grep],
  ["rg", {
    valued: "efgtTmABCjMrEd",
    longValued: ["--regexp", "--file", "--glob", "--iglob", "--type", "--type-not", "--type-add", "--max-count", "--after-context", "--before-context", "--context", "--threads", "--max-columns", "--replace", "--encoding", "--max-depth", "--max-filesize", "--sort", "--sortr", "--pre", "--pre-glob", "--engine", "--ignore-file", "--path-separator", "--context-separator", "--field-match-separator", "--field-context-separator"],
    scriptOptions: ["-e", "-f", "--regexp", "--file"]
  }],
  ["awk", awk],
  ["gawk", awk],
  ["sed", sed],
  ["gsed", sed]
]);
var wrappers = new Map([
  ["sudo", {
    valued: "CDghpRrTtUu",
    longValued: ["--close-from", "--chdir", "--group", "--host", "--prompt", "--chroot", "--role", "--type", "--command-timeout", "--other-user", "--user"],
    stops: ["-e", "--edit", "-l", "--list", "-v", "--validate", "-V", "--version", "-K", "--remove-timestamp"],
    folderOptions: ["-D", "--chdir"],
    takesAssignments: true
  }],
  ["env", {
    valued: "aCPSu",
    longValued: ["--argv0", "--chdir", "--split-string", "--unset"],
    folderOptions: ["-C", "--chdir"],
    codeOptions: ["-S", "--split-string"],
    takesAssignments: true
  }],
  ["doas", { valued: "aCu", stops: ["-C", "-L"] }],
  ["timeout", { valued: "ks", longValued: ["--kill-after", "--signal"], leadingOperands: 1 }],
  ["flock", { valued: "wEc", longValued: ["--timeout", "--wait", "--conflict-exit-code", "--command"], codeOptions: ["-c", "--command"], leadingOperands: 1 }],
  ["stdbuf", { valued: "ioe", longValued: ["--input", "--output", "--error"] }],
  ["watch", { valued: "nq", optional: "d", longValued: ["--interval", "--equexit"], shellUnless: ["-x", "--exec"] }],
  ["nohup", {}],
  ["nice", { valued: "n", longValued: ["--adjustment"] }],
  ["time", { valued: "fo", longValued: ["--format", "--output"] }],
  ["exec", { valued: "a" }],
  ["command", { stops: ["-v", "-V"] }],
  ["xargs", {
    valued: "aEdILnPs",
    optional: "eil",
    longValued: ["--arg-file", "--delimiter", "--max-args", "--max-chars", "--max-procs", "--process-slot-var"]
  }]
]);
var inlineCodeFlags = new Map([
  ["python", ["-c"]],
  ["python2", ["-c"]],
  ["python3", ["-c"]],
  ["node", ["-e", "--eval", "-p", "--print"]],
  ["bun", ["-e", "--eval", "-p", "--print"]],
  ["deno", ["eval"]],
  ["ruby", ["-e"]],
  ["perl", ["-e", "-E"]],
  ["php", ["-r"]],
  ["lua", ["-e"]],
  ["osascript", ["-e"]]
]);
function parseShell(line) {
  const result = { commands: [], writes: [], reads: [], fetches: [], isFullyParsed: true };
  parseLine(line, "", result);
  return result;
}
function parseLine(line, folder, result) {
  if (line.includes("\x01")) {
    result.isFullyParsed = false;
    return;
  }
  try {
    const { text, markers } = scan(line, 0, false);
    walk(parse(text, (name) => name === "" ? undefined : `$${name}`), markers, folder, result);
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof Error && error.message.startsWith("Bad substitution: ")))
      throw error;
    result.isFullyParsed = false;
  }
}
function scan(source, start, isNested) {
  const markers = [];
  const heredocs = [];
  const mark = (marker) => `\x01${markers.push(marker) - 1}\x01`;
  let text = "";
  let depth = 0;
  let cases = 0;
  let index = start;
  let isWordStart = true;
  while (index < source.length) {
    const char = source.charAt(index);
    const next = source.charAt(index + 1);
    if (char === `
`) {
      text += " ; ";
      index = readHeredocBodies(source, index + 1, heredocs.splice(0));
      isWordStart = true;
      continue;
    }
    if (char === " " || char === "\t") {
      text += char;
      index += 1;
      isWordStart = true;
      continue;
    }
    if (char === "#") {
      if (isWordStart)
        index = lineEnd(source, index);
      else {
        text += "\\#";
        index += 1;
      }
      continue;
    }
    if (char === "\\") {
      if (next === "")
        throw new SyntaxError("The line ends with a backslash.");
      if (next !== `
`) {
        text += char + next;
        isWordStart = false;
      }
      index += 2;
      continue;
    }
    if (char === "'" || char === "$" && next === "'") {
      const close = closingQuote(source, index + (char === "$" ? 2 : 1), "'", char === "$");
      text += source.slice(index, close + 1);
      index = close + 1;
      isWordStart = false;
      continue;
    }
    if (char === '"') {
      const quoted = readDoubleQuoted(source, index, mark);
      text += quoted.text;
      index = quoted.end;
      isWordStart = false;
      continue;
    }
    const expansion = expansionAt(source, index);
    if (expansion !== undefined) {
      text += mark(expansion);
      index = expansion.end;
      isWordStart = false;
      continue;
    }
    if ((char === "<" || char === ">") && next === "(") {
      const close = scan(source, index + 2, true).end;
      text += mark({ raw: source.slice(index, close + 1), code: [source.slice(index + 2, close)] });
      index = close + 1;
      isWordStart = false;
      continue;
    }
    if (char === "(" && next === "(" && isWordStart) {
      const end = arithmeticEnd(source, index + 2);
      if (end !== undefined) {
        if (substitutionsIn(source.slice(index + 2, end - 2)).length > 0)
          throw new SyntaxError("An arithmetic command runs a substitution.");
        index = end;
        continue;
      }
    }
    if (source.startsWith("<<<", index)) {
      text += "<<<";
      index += 3;
      isWordStart = true;
      continue;
    }
    if (char === "<" && next === "<") {
      const heredoc = readHeredocOperator(source, index);
      heredocs.push(heredoc);
      text += ` <<< ${mark(heredoc.marker)} `;
      index = heredoc.end;
      isWordStart = true;
      continue;
    }
    if (isWordStart) {
      descriptorPattern.lastIndex = index;
      const descriptor = descriptorPattern.exec(source);
      if (descriptor !== null) {
        index += descriptor[0].length;
        continue;
      }
      if (startsWord(source, index, "case"))
        cases += 1;
      if (startsWord(source, index, "esac") && cases > 0)
        cases -= 1;
    }
    if (char === "(")
      depth += 1;
    if (char === ")") {
      if (depth > 0)
        depth -= 1;
      else if (cases === 0) {
        if (!isNested)
          throw new SyntaxError("The line closes a parenthesis it never opened.");
        if (heredocs.length > 0)
          throw new SyntaxError("A heredoc inside a substitution has no body.");
        return { text, markers, end: index };
      }
    }
    text += char;
    index += 1;
    isWordStart = separators.includes(char);
  }
  if (isNested)
    throw new SyntaxError("A substitution is never closed.");
  if (depth > 0)
    throw new SyntaxError("A parenthesis is never closed.");
  if (heredocs.length > 0)
    throw new SyntaxError("A heredoc has no body.");
  return { text, markers, end: index };
}
function readDoubleQuoted(source, start, mark) {
  let text = '"';
  let index = start + 1;
  while (index < source.length) {
    const char = source.charAt(index);
    if (char === '"')
      return { text: `${text}"`, end: index + 1 };
    if (char === "\\") {
      if (source.charAt(index + 1) !== `
`)
        text += source.slice(index, index + 2);
      index += 2;
      continue;
    }
    const expansion = expansionAt(source, index);
    if (expansion !== undefined) {
      text += mark(expansion);
      index = expansion.end;
      continue;
    }
    text += char;
    index += 1;
  }
  throw new SyntaxError("A double quote is never closed.");
}
function expansionAt(source, index) {
  if (source.startsWith("$((", index)) {
    const end = arithmeticEnd(source, index + 3);
    if (end !== undefined)
      return { raw: source.slice(index, end), code: substitutionsIn(source.slice(index + 3, end - 2)), end };
  }
  if (source.startsWith("$(", index)) {
    const close = scan(source, index + 2, true).end;
    return { raw: source.slice(index, close + 1), code: [source.slice(index + 2, close)], end: close + 1 };
  }
  if (source.charAt(index) === "`") {
    const close = closingQuote(source, index + 1, "`", true);
    return { raw: source.slice(index, close + 1), code: [source.slice(index + 1, close).replace(/\\([\\`$])/g, "$1")], end: close + 1 };
  }
  return;
}
function substitutionsIn(text) {
  const code = [];
  let index = 0;
  while (index < text.length) {
    if (text.charAt(index) === "\\") {
      index += 2;
      continue;
    }
    const expansion = expansionAt(text, index);
    if (expansion === undefined)
      index += 1;
    else {
      code.push(...expansion.code);
      index = expansion.end;
    }
  }
  return code;
}
function arithmeticEnd(source, from) {
  let depth = 0;
  for (let index = from;index < source.length; index += 1) {
    const char = source.charAt(index);
    if (char === "(")
      depth += 1;
    if (char !== ")")
      continue;
    if (depth > 0)
      depth -= 1;
    else
      return source.charAt(index + 1) === ")" ? index + 2 : undefined;
  }
  throw new SyntaxError("An arithmetic expansion is never closed.");
}
function closingQuote(source, from, quote, isEscapable) {
  for (let index = from;index < source.length; index += 1) {
    const char = source.charAt(index);
    if (isEscapable && char === "\\")
      index += 1;
    else if (char === quote)
      return index;
  }
  throw new SyntaxError(`A ${quote} quote is never closed.`);
}
function lineEnd(source, index) {
  const end = source.indexOf(`
`, index);
  return end < 0 ? source.length : end;
}
function startsWord(source, index, word) {
  return source.startsWith(word, index) && /^$|[\s;&|()<>]/.test(source.charAt(index + word.length));
}
function readHeredocOperator(source, index) {
  let end = index + 2;
  const stripsTabs = source.charAt(end) === "-";
  if (stripsTabs)
    end += 1;
  while (source.charAt(end) === " " || source.charAt(end) === "\t")
    end += 1;
  let delimiter = "";
  let isQuoted = false;
  while (end < source.length && !/[\s;&|()<>]/.test(source.charAt(end))) {
    const char = source.charAt(end);
    if (char === "'" || char === '"') {
      const close = closingQuote(source, end + 1, char, char === '"');
      delimiter += source.slice(end + 1, close);
      isQuoted = true;
      end = close + 1;
    } else if (char === "\\") {
      delimiter += source.charAt(end + 1);
      isQuoted = true;
      end += 2;
    } else {
      delimiter += char;
      end += 1;
    }
  }
  if (delimiter === "")
    throw new SyntaxError("A heredoc has no delimiter.");
  return { delimiter, stripsTabs, isQuoted, marker: { raw: "", code: [] }, end };
}
function readHeredocBodies(source, from, heredocs) {
  let index = from;
  for (const heredoc of heredocs) {
    const lines = [];
    for (;; ) {
      if (index >= source.length)
        throw new SyntaxError(`The heredoc ${heredoc.delimiter} never ends.`);
      const end = lineEnd(source, index);
      const line = heredoc.stripsTabs ? source.slice(index, end).replace(/^\t+/, "") : source.slice(index, end);
      index = end + 1;
      if (line === heredoc.delimiter)
        break;
      lines.push(line);
    }
    heredoc.marker.raw = lines.join(`
`);
    heredoc.marker.code = heredoc.isQuoted ? [] : substitutionsIn(heredoc.marker.raw);
  }
  return index;
}
function walk(tokens, markers, start, result) {
  let folder = start;
  const subshells = [];
  let command = newCommand(undefined);
  let caseState;
  for (let index = 0;index < tokens.length; index += 1) {
    const token = tokens[index];
    if (typeof token !== "string" && "comment" in token)
      throw new SyntaxError("The line holds a comment the scanner left.");
    if (isWordToken(token)) {
      const word = wordOf(token, markers, folder, result);
      if (caseState === "header") {
        if (word.text === "in")
          caseState = "pattern";
      } else if (caseState === "pattern") {
        if (word.text === "esac")
          caseState = undefined;
      } else if (word.text === "case" && command.words.every((earlier) => reservedWords.has(earlier.text))) {
        caseState = "header";
      } else
        command.words.push(word);
      continue;
    }
    const operator = token.op;
    if (redirectOperators.has(operator)) {
      const target = tokens[index + 1];
      if (target === undefined || !isWordToken(target))
        throw new SyntaxError(`The redirection ${operator} has no target.`);
      index += 1;
      command.redirects.push({ operator, target: wordOf(target, markers, folder, result) });
      continue;
    }
    if (caseState !== undefined) {
      if (caseState === "pattern" && operator === ")")
        caseState = undefined;
      continue;
    }
    const following = tokens[index + 1];
    if (operator === "(" && command.words.length === 1 && following !== undefined && !isWordToken(following) && "op" in following && following.op === ")") {
      command = newCommand(undefined);
      index += 1;
      continue;
    }
    const before = result.commands.length;
    folder = finish(command, operator, folder, result);
    const writer = result.commands.length > before ? result.commands.length - 1 : undefined;
    command = newCommand(operator === "|" || operator === "|&" ? { writer } : undefined);
    if (operator === "(")
      subshells.push(folder);
    else if (operator === ")") {
      const outer = subshells.pop();
      if (outer === undefined)
        throw new SyntaxError("The line closes a subshell it never opened.");
      folder = outer;
    } else if (casePatternStarts.has(operator))
      caseState = "pattern";
    else if (!sequenceOperators.has(operator))
      throw new SyntaxError(`The parser does not know the operator ${operator}.`);
  }
  finish(command, ";", folder, result);
}
function newCommand(pipe) {
  return { words: [], redirects: [], pipe };
}
function isWordToken(token) {
  return typeof token === "string" || "op" in token && token.op === "glob";
}
function wordOf(token, markers, folder, result) {
  const raw = typeof token === "string" ? token : token.pattern;
  for (const match of raw.matchAll(markerPattern)) {
    for (const code of markers[Number(match[1])].code)
      parseLine(code, folder, result);
  }
  return {
    text: raw.replace(markerPattern, (_, index) => markers[Number(index)].raw),
    isGlob: typeof token !== "string",
    isDynamic: /[$\u0001]/.test(basename2(raw))
  };
}
function finish(command, operator, folder, result) {
  for (const redirect of command.redirects)
    addRedirect(redirect, folder, result);
  const words = withoutPrefixes(command.words);
  const [first, ...args] = words;
  if (first === undefined || first.text === "for" || first.text === "select")
    return folder;
  const here = command.redirects.findLast((redirect) => redirect.operator === "<<<");
  const stdin = here !== undefined ? { type: "text", text: here.target.text } : command.pipe !== undefined ? { type: "pipe" } : undefined;
  const reader = result.commands.length;
  const changed = addCommand(first, args, folder, stdin, result);
  const read = result.commands[reader];
  const writer = command.pipe?.writer;
  if (read !== undefined && writer !== undefined && here === undefined)
    result.commands[reader] = { ...read, input: writer };
  const isPiped = command.pipe !== undefined || operator === "|" || operator === "|&" || operator === "&";
  return changed === undefined || isPiped ? folder : changed;
}
function withoutPrefixes(words) {
  let start = 0;
  for (;; ) {
    const text = words[start]?.text;
    if (text === undefined)
      break;
    if (text === "function")
      start += 2;
    else if (reservedWords.has(text) || assignmentPattern.test(text))
      start += 1;
    else
      break;
  }
  return words.slice(start);
}
function addRedirect({ operator, target }, folder, result) {
  if (operator === "<" || operator === "<>")
    addPath(result, "reads", target, folder);
  if (writeRedirects.has(operator) || operator === ">&" && !/^([0-9]+|-)$/.test(target.text))
    addPath(result, "writes", target, folder);
}
function addCommand(first, args, folder, stdin, result) {
  if (first.isDynamic || first.isGlob)
    result.isFullyParsed = false;
  const program = basename2(first.text);
  if (program === "git")
    addGit(first, args, folder, result);
  else if (program === "find")
    addFind(first, args, folder, result);
  else if (wrappers.has(program))
    addWrapper(first, program, args, folder, stdin, result);
  else {
    const flags = expandFlags(program, args);
    const runner = result.commands.push({ argv: [first.text, ...flags], folder }) - 1;
    addEffects(program, args, flags, folder, stdin, result);
    runBy(runner, result);
    if (program === "cd")
      return changedFolder(args, folder);
  }
  return;
}
function addGit(first, args, folder, result) {
  let index = 0;
  let gitFolder = folder;
  const settings = [];
  for (let text = args[0]?.text;text?.startsWith("-") === true; text = args[index]?.text) {
    const value = args[index + 1]?.text ?? "";
    if (text === "-C")
      gitFolder = joinFolder(gitFolder, value);
    if (text === "-c" && /^alias\.[^=]*=\s*!/i.test(value))
      result.isFullyParsed = false;
    if (text === "-c" || text === "--config-env")
      settings.push(text, value);
    if (text.startsWith("--config-env="))
      settings.push(text);
    index += gitValuedOptions.has(text) ? 2 : 1;
  }
  result.commands.push({ argv: [first.text, ...settings, ...expandFlags("git", args.slice(index))], folder: gitFolder });
}
function addFind(first, args, folder, result) {
  const own = [];
  const actions = [];
  for (let index = 0;index < args.length; index += 1) {
    const text = args[index].text;
    if (!findActions.has(text)) {
      own.push(text);
      continue;
    }
    const end = args.findIndex((word, at) => at > index && (word.text === ";" || word.text === "+"));
    actions.push(args.slice(index + 1, end < 0 ? args.length : end));
    index = end < 0 ? args.length : end;
  }
  const runner = result.commands.push({ argv: [first.text, ...own], folder }) - 1;
  const starts = findStarts(args);
  if (own.includes("-delete"))
    for (const start of starts)
      addPath(result, "writes", start, folder);
  for (const action of actions)
    addFindAction(action, starts, folder, result);
  runBy(runner, result);
}
function addFindAction(action, starts, folder, result) {
  const [first, ...args] = action;
  if (first === undefined)
    return;
  const reads = result.reads.length;
  const writes = result.writes.length;
  addCommand(first, args, folder, undefined, result);
  if (!action.some((word) => word.text.includes("{}")))
    return;
  result.reads.splice(reads);
  result.writes.splice(writes);
  for (const start of starts) {
    const found = { commands: [], reads: result.reads, writes: result.writes, fetches: [], isFullyParsed: true };
    const [foundFirst, ...foundArgs] = action.map((word) => foundWord(word, start));
    addCommand(foundFirst, foundArgs, folder, undefined, found);
    if (!found.isFullyParsed)
      result.isFullyParsed = false;
  }
}
function foundWord(word, start) {
  if (!word.text.includes("{}"))
    return word;
  return { text: word.text.replaceAll("{}", start.text), isGlob: word.isGlob || start.isGlob, isDynamic: word.isDynamic || start.isDynamic };
}
function findStarts(args) {
  let index = 0;
  for (let text = args[0]?.text;text === "-D" || /^-([HLP]|O\d*)$/.test(text ?? ""); text = args[index]?.text)
    index += text === "-D" ? 2 : 1;
  const end = args.findIndex((word, at) => at >= index && /^[-(!),]/.test(word.text));
  const starts = args.slice(index, end < 0 ? args.length : end);
  return starts.length > 0 ? starts : [literal(".")];
}
function addWrapper(first, program, args, folder, stdin, result) {
  const wrapper = wrappers.get(program);
  if (program === "xargs" && stdin?.type !== "text")
    result.isFullyParsed = false;
  const { options, operands } = readArguments(args, wrapper, true);
  let start = args.length - operands.length;
  if (options.some((option) => wrapper.stops?.includes(option.name) === true))
    start = args.length;
  start += wrapper.leadingOperands ?? 0;
  while (wrapper.takesAssignments === true && assignmentPattern.test(args[start]?.text ?? ""))
    start += 1;
  const hasTrailingCode = wrapper.codeOptions?.includes(args[start]?.text ?? "") === true;
  const runner = result.commands.push({ argv: [first.text, ...expandFlags(program, args.slice(0, start))], folder }) - 1;
  const innerFolder = options.findLast((option) => wrapper.folderOptions?.includes(option.name) === true)?.value;
  const wrappedFolder = innerFolder === undefined ? folder : joinFolder(folder, innerFolder.text);
  const code = hasTrailingCode ? args[start + 1] : options.findLast((option) => wrapper.codeOptions?.includes(option.name) === true)?.value;
  const rest = args.slice(hasTrailingCode ? start + 2 : start);
  const isShell = wrapper.shellUnless !== undefined && !options.some((option) => wrapper.shellUnless?.includes(option.name) === true);
  const [innerFirst, ...innerArgs] = rest;
  if (code !== undefined || isShell)
    parseLine([...code === undefined ? [] : [code], ...rest].map((word) => word.text).join(" "), wrappedFolder, result);
  else if (innerFirst !== undefined)
    addCommand(innerFirst, innerArgs, wrappedFolder, stdin, result);
  runBy(runner, result);
}
function runBy(runner, result) {
  for (const command of result.commands.slice(runner + 1))
    command.runner ??= runner;
}
function addEffects(program, args, flags, folder, stdin, result) {
  const fileProgram = fileReaders.get(program);
  const fileWriter = fileWriters.get(program);
  const copyProgram = copyPrograms.get(program);
  const fetcher = fetchers.get(program);
  const inlineFlags = inlineCodeFlags.get(program);
  if (program === "eval")
    result.isFullyParsed = false;
  else if (shells.has(program))
    addShell(args, folder, stdin, result);
  else if (program === "ssh")
    addSsh(args, stdin, result);
  else if (program === "su")
    addSu(args, folder, result);
  else if (program === "source" || program === ".")
    addPath(result, "reads", readArguments(args, {}, true).operands[0], folder);
  else if (program === "dd")
    for (const word of args.filter((arg) => arg.text.startsWith("of=")))
      addPath(result, "writes", { ...word, text: word.text.slice(3) }, folder);
  else if (fileWriter !== undefined)
    for (const operand of readArguments(args, fileWriter, false).operands)
      addPath(result, "writes", operand, folder);
  else if (copyProgram !== undefined)
    addCopy(copyProgram, args, folder, result);
  else if (fileProgram !== undefined)
    addFileArguments(fileProgram, args, folder, result);
  else if (fetcher !== undefined)
    addFetches(fetcher, args, result);
  else if (inlineFlags !== undefined) {
    if (program === "perl" && readArguments(args, perl, false).options.some((option) => option.name === "-i"))
      addFileArguments(perl, args, folder, result);
    const script = args.find((word) => !word.text.startsWith("-") || word.text === "-");
    const readsCodeFromPipe = stdin?.type === "pipe" && (script === undefined || script.text === "-");
    if (flags.some((flag) => inlineFlags.includes(flag)) || stdin?.type === "text" || readsCodeFromPipe)
      result.isFullyParsed = false;
  }
}
function addShell(args, folder, stdin, result) {
  const { options, operands } = readArguments(args, { valued: "oO", longValued: ["--rcfile", "--init-file"] }, true);
  const script = operands[0];
  if (options.some((option) => option.name === "-c")) {
    if (script !== undefined)
      parseLine(script.text, folder, result);
  } else if (script === undefined || options.some((option) => option.name === "-s"))
    addStdinCode(stdin, folder, result);
}
function addSsh(args, stdin, result) {
  const { operands } = readArguments(args, { valued: "BbcDEeFIiJLlmOoPpQRSWw" }, true);
  const remote = operands.slice(1);
  if (remote.length > 0)
    parseLine(remote.map((word) => word.text).join(" "), "~", result);
  else if (operands.length > 0)
    addStdinCode(stdin, "~", result);
}
function addSu(args, folder, result) {
  const code = readArguments(args, su, false).options.findLast((option) => suCodeOptions.includes(option.name))?.value;
  if (code !== undefined)
    parseLine(code.text, folder, result);
}
function addFetches(fetcher, args, result) {
  const { options, operands } = readArguments(args, fetcher, false);
  const urls = [...options.filter((option) => option.name === "--url").flatMap((option) => option.value === undefined ? [] : [option.value]), ...operands];
  for (const url of urls)
    result.fetches.push(/^[a-z][a-z0-9+.-]*:\/\//i.test(url.text) ? url.text : `http://${url.text}`);
}
function addStdinCode(stdin, folder, result) {
  if (stdin?.type === "text")
    parseLine(stdin.text, folder, result);
  if (stdin?.type === "pipe")
    result.isFullyParsed = false;
}
function addCopy(program, args, folder, result) {
  const { options, operands } = readArguments(args, program, false);
  const target = options.findLast((option) => program.targetOptions?.includes(option.name) === true)?.value;
  const only = operands[0];
  if (program.linksHere === true && target === undefined && operands.length === 1 && only !== undefined) {
    addPath(result, "writes", { ...only, text: basename2(only.text) }, folder);
    return;
  }
  const destination = target ?? operands.at(-1);
  const sources = target === undefined ? operands.slice(0, -1) : operands;
  if (destination === undefined || sources.length === 0)
    return;
  const isLocal = (word) => program.skipsRemote !== true || !/^[^/]*:/.test(word.text);
  for (const source of sources.filter(isLocal)) {
    if (program.sources !== undefined)
      addPath(result, program.sources, source, folder);
    if (isLocal(destination) && !source.isGlob && !destination.isGlob)
      addPathText(result, "writes", `${destination.text.replace(/\/+$/, "")}/${basename2(source.text)}`, folder);
  }
  if (isLocal(destination))
    addPath(result, "writes", destination, folder);
}
function addFileArguments(program, args, folder, result) {
  const { options, operands } = readArguments(args, program, false);
  const inPlace = options.find((option) => program.inPlaceOptions?.includes(option.name) === true && (program !== awk || option.value?.text === "inplace"));
  let files = operands;
  if (program === sed && inPlace !== undefined && inPlace.value === undefined) {
    const suffix = files[0]?.text;
    const hasScriptOption = options.some((option) => program.scriptOptions?.includes(option.name) === true);
    if (suffix === "" || !hasScriptOption && suffix !== undefined && /^\.[\w.-]*$/.test(suffix))
      files = files.slice(1);
  }
  if (program.scriptOptions !== undefined && !options.some((option) => program.scriptOptions?.includes(option.name) === true))
    files = files.slice(1);
  if (program.takesAssignments === true)
    files = files.filter((file) => !assignmentPattern.test(file.text));
  for (const file of files)
    addPath(result, inPlace === undefined ? "reads" : "writes", file, folder);
}
function readArguments(args, spec, stopsAtOperand) {
  const options = [];
  const operands = [];
  for (let index = 0;index < args.length; index += 1) {
    const word = args[index];
    const text = word.text;
    if (text === "--") {
      operands.push(...args.slice(index + 1));
      break;
    }
    if (word.isGlob || text === "-" || !text.startsWith("-")) {
      if (stopsAtOperand) {
        operands.push(...args.slice(index));
        break;
      }
      operands.push(word);
      continue;
    }
    if (text.startsWith("--")) {
      const equals = text.indexOf("=");
      if (equals >= 0)
        options.push({ name: text.slice(0, equals), value: literal(text.slice(equals + 1)) });
      else if (spec.longValued?.includes(text) === true) {
        options.push({ name: text, value: args[index + 1] });
        index += 1;
      } else
        options.push({ name: text, value: undefined });
      continue;
    }
    for (let at = 1;at < text.length; at += 1) {
      const letter = text.charAt(at);
      const rest = text.slice(at + 1);
      if (spec.optional?.includes(letter) === true) {
        options.push({ name: `-${letter}`, value: rest === "" ? undefined : literal(rest) });
        break;
      }
      if (spec.valued?.includes(letter) === true) {
        if (rest !== "")
          options.push({ name: `-${letter}`, value: literal(rest) });
        else {
          options.push({ name: `-${letter}`, value: args[index + 1] });
          index += 1;
        }
        break;
      }
      options.push({ name: `-${letter}`, value: undefined });
    }
  }
  return { options, operands };
}
function expandFlags(program, args) {
  const texts = args.map((word) => word.text);
  if (nonGetoptPrograms.has(program))
    return texts;
  const spec = fileReaders.get(program) ?? wrappers.get(program);
  const takesValue = `${spec?.valued ?? ""}${spec?.optional ?? ""}`;
  const end = texts.indexOf("--");
  return texts.flatMap((text, index) => end >= 0 && index > end || !clusterPattern.test(text) ? [text] : expandCluster(text, takesValue));
}
function expandCluster(cluster, takesValue) {
  const flags = [];
  for (let index = 1;index < cluster.length; index += 1) {
    const letter = cluster.charAt(index);
    if (takesValue.includes(letter) && index < cluster.length - 1)
      return [...flags, `-${cluster.slice(index)}`];
    flags.push(`-${letter}`);
  }
  return flags;
}
function changedFolder(args, folder) {
  const target = args.find((word) => !word.text.startsWith("-") || word.text === "-");
  if (target === undefined)
    return "~";
  return joinFolder(folder, target.text === "-" ? "$OLDPWD" : target.text);
}
function addPath(result, access, word, folder) {
  if (word !== undefined && !word.isGlob)
    addPathText(result, access, word.text, folder);
}
function addPathText(result, access, path, folder) {
  if (path === "" || path.startsWith("/dev/"))
    return;
  const joined = joinFolder(folder, path);
  if (dynamicPattern.test(joined.replace(homePrefix2, "")))
    result.isFullyParsed = false;
  result[access].push(joined);
}
function joinFolder(folder, path) {
  return folder === "" || /^(\/|~|\$HOME(\/|$))/.test(path) ? path : `${folder}/${path}`;
}
function literal(text) {
  return { text, isGlob: false, isDynamic: false };
}

// node_modules/@cmodjs/core/utils/call-effects.js
import { resolve as resolve2 } from "./cmod-vendor.js";
function callEffects(use, workspace) {
  const { fs } = workspace;
  const absolute = (path, folder = workspace.cwd) => resolve2(folder, expandHome(path, workspace.home, workspace.configRoot));
  const access = (path) => ({ path: absolute(path), contents: undefined });
  const effects = { shell: undefined, reads: [], writes: [], urls: [], subagent: undefined };
  if (use.tool === "Bash") {
    const line = textField(use, "command");
    const parsed = parseShell(line);
    const commands = parsed.commands.map(({ argv, folder }) => ({ argv, folder: absolute(folder) }));
    effects.shell = { line, commands, isFullyParsed: parsed.isFullyParsed };
    effects.reads = parsed.reads.map(access);
    effects.writes = parsed.writes.map(access);
    effects.urls = parsed.fetches;
  } else if (use.tool === "PowerShell") {
    effects.shell = { line: textField(use, "command"), commands: [], isFullyParsed: false };
  } else if (use.tool === "Edit") {
    const path = absolute(textField(use, "file_path"));
    effects.writes = [{ path, contents: once(() => editedContents(use, path, fs)) }];
  } else if (use.tool === "Write") {
    const path = absolute(textField(use, "file_path"));
    const content = textField(use, "content");
    effects.writes = [{ path, contents: once(async () => contentsOf(content, await previousContentOf(path, fs))) }];
  } else if (use.tool === "NotebookEdit") {
    const path = absolute(textField(use, "notebook_path"));
    effects.writes = [{ path, contents: once(async () => contentsOf(undefined, await previousContentOf(path, fs))) }];
  } else if (use.tool === "Read") {
    effects.reads = [access(textField(use, "file_path"))];
  } else if (use.tool === "Grep") {
    effects.reads = [access(optionalTextField(use, "path") ?? "")];
  } else if (use.tool === "Glob") {
    const folder = absolute(optionalTextField(use, "path") ?? "");
    effects.reads = [{ path: absolute(textField(use, "pattern"), folder), contents: undefined }];
  } else if (use.tool === "WebFetch") {
    effects.urls = [textField(use, "url")];
  } else if (use.tool === "Agent") {
    effects.subagent = optionalTextField(use, "subagent_type") ?? "general-purpose";
  }
  return effects;
}
async function editedContents(use, path, fs) {
  const previousContent = await previousContentOf(path, fs);
  const oldString = textField(use, "old_string");
  const newString = textField(use, "new_string");
  if (oldString === "")
    return contentsOf(previousContent === undefined || previousContent === "" ? newString : undefined, previousContent);
  if (previousContent === undefined || !previousContent.includes(oldString))
    return contentsOf(undefined, previousContent);
  const content = fieldOf(use, "replace_all") === true ? previousContent.split(oldString).join(newString) : previousContent.replace(oldString, () => newString);
  return contentsOf(content, previousContent);
}
async function previousContentOf(path, fs) {
  const stat = await fs.stat(path).catch(ifMissing(undefined));
  return stat?.kind === "file" ? fs.read(path) : undefined;
}
function contentsOf(content, previousContent) {
  return { ...content === undefined ? {} : { content }, ...previousContent === undefined ? {} : { previousContent } };
}
function once(load) {
  let loaded;
  return () => loaded ??= load();
}
function fieldOf(use, name) {
  return use.input[name];
}

class InvalidCall extends Error {
}
function textField(use, name) {
  const value = fieldOf(use, name);
  if (typeof value !== "string")
    throw new InvalidCall(`The ${use.tool} call has no text field ${name}.`);
  return value;
}
function optionalTextField(use, name) {
  return fieldOf(use, name) === undefined ? undefined : textField(use, name);
}

// node_modules/@cmodjs/core/runtime/hooks.js
function classicHook(event, hook, report) {
  const routed = async (e, next) => {
    const ours = await Promise.resolve().then(() => hook(e, next.signal)).catch((error) => {
      report({ id: `hook:${event}`, message: `The ${event} listener failed`, error });
      return;
    });
    if (ours === undefined)
      return next(e);
    return mergeClassic(await next(e), ours);
  };
  return routed;
}
function classicFailure(failed) {
  const routed = async (e, error, next) => {
    const ours = await failed(e, error);
    return ours === undefined ? undefined : mergeClassic(await next(e), ours);
  };
  return routed;
}
var frontmatter = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
var baseDirectoryLine = /^Base directory for this skill: [^\n]*\n\n/;
function userSkillHook(claude) {
  return async (e, next) => {
    const { name, root } = claude.plugin;
    if (!e.skill.startsWith(`${name}:`))
      return next(e);
    const skill = e.skill.slice(name.length + 1);
    const skills = `${root}/skills`;
    if (!await claude.fs.exists(skills) || !(await claude.fs.list(skills)).some((entry) => entry.name === skill))
      return next(e);
    if ((await claude.fs.stat(`${skills}/${skill}`)).kind !== "dir")
      return next(e);
    const env = { HOME: await claude.env.home(), CLAUDE_CONFIG_DIR: await claude.env.configHome() };
    for (const { folder } of configFolders(env, name, await claude.session.root()).toReversed()) {
      const path = `${folder}/skills/${skill}/SKILL.md`;
      if (await claude.fs.exists(path))
        return { text: `${baseDirectoryLine.exec(e.text)?.[0] ?? ""}${(await claude.fs.read(path)).replace(frontmatter, "")}` };
    }
    return next(e);
  };
}
async function callFiles(name, claude, folders, use, cwd) {
  try {
    const { home, configRoot } = await folders;
    if (home === undefined)
      throw new Error("HOME is not set, so ~ in a path has no meaning.");
    const { shell, reads, writes } = callEffects(use, { cwd, home, ...configRoot === undefined ? {} : { configRoot }, fs: claude.fs });
    const known = (accesses) => accesses.map(({ path }) => path).filter((path) => shell === undefined || !dynamicPattern.test(path));
    const unchecked = (path) => (error) => {
      if (!isMissing(error))
        claude.ui.warn("call:files", `${name}: the ${use.tool} call reads ${path}, which could not be checked: ${messageOf(error)}`);
      return;
    };
    const read = await Promise.all(known(reads).map(async (path) => (await claude.fs.stat(path).catch(unchecked(path)))?.kind === "file" ? [path] : []));
    return { read: read.flat(), changed: known(writes) };
  } catch (error) {
    if (!(error instanceof InvalidCall))
      claude.ui.warn("call:files", `${name}: the ${use.tool} call lists no files: ${messageOf(error)}`);
    return { read: [], changed: [] };
  }
}
function mergeClassic(below, ours) {
  const merged = { ...below, ...ours };
  const context = [...below["additionalContext"] ?? [], ...ours["additionalContext"] ?? []];
  if (context.length > 0)
    merged["additionalContext"] = context;
  return merged;
}

// node_modules/@cmodjs/core/runtime/programs.js
function lastLineOf(text) {
  const trimmed = text.trim();
  return trimmed === "" ? undefined : trimmed.slice(trimmed.lastIndexOf(`
`) + 1).trim();
}
function cmodError(stderr, command) {
  const line = lastLineOf(stderr) ?? "";
  const prefix = `cmod ${command}: `;
  return line.startsWith(prefix) ? line.slice(prefix.length) : line;
}
async function readLines(stream, onLine) {
  let pending = "";
  let lastError = "";
  let piece = await stream.next();
  while (piece.done !== true) {
    if (piece.value.stream === "stderr") {
      lastError = lastLineOf(piece.value.text) ?? lastError;
    } else {
      const lines = `${pending}${piece.value.text}`.split(`
`);
      pending = lines.pop() ?? "";
      for (const text of lines)
        onLine(text);
    }
    piece = await stream.next();
  }
  if (pending !== "")
    onLine(pending);
  return { code: piece.value.code, signal: piece.value.signal, lastError };
}
var stopSignals = ["SIGTERM", "SIGHUP", "SIGINT"];
function stoppedBy(signal) {
  return `was stopped by ${signal}.`;
}
function isStoppedFromOutside(error) {
  const message = messageOf(error);
  return stopSignals.some((signal) => message.endsWith(stoppedBy(signal)));
}
function spawnCmod(claude, args, session, env = {}) {
  return claude.process.spawn({ argv: ["cmod", ...args], env: { ...env, CLAUDE_CODE_SESSION_ID: session } });
}
async function isHeld(claude, lock, staleMs) {
  const now = await claude.clock.now();
  const holders = await claude.fs.list(lock).catch(ifMissing([]));
  const touched = await Promise.all(holders.map(async ({ name }) => (await claude.fs.stat(`${lock}/${name}`).catch(ifMissing(undefined)))?.mtimeMs ?? 0));
  return touched.some((at) => now - at < staleMs);
}
async function cmodStore(claude) {
  return storeFolder({ HOME: await claude.env.home(), XDG_DATA_HOME: await claude.env.dataHome() });
}
async function newestCmodVersion(claude) {
  const store = await cmodStore(claude);
  return readCmodVersion({
    read: cmodStoreFile(claude),
    list: async (folder) => (await claude.fs.list(folder).catch(ifMissing([]))).map((entry) => entry.name),
    exists: async (path) => await claude.fs.stat(path).catch(ifMissing(undefined)) !== undefined
  }, store);
}
async function heldCmodVersion(claude) {
  return readHeldCmodVersion(cmodStoreFile(claude), await cmodStore(claude));
}
var cmodStoreFile = (claude) => (path) => claude.fs.read(path).catch(ifMissing(undefined));
async function runCmod(claude, args, session) {
  const lines = [];
  const { code, signal, lastError } = await readLines(spawnCmod(claude, args, session), (line) => void lines.push(line));
  const command = `cmod ${args.slice(0, 2).join(" ")}`;
  if (signal !== null)
    throw new Error(`${command} ${stoppedBy(signal)}`);
  if (code !== 0)
    throw new Error(cmodError(lastError, args[0]) || `${command} ${formatExit(code, "")}.`);
  return lines.join(`
`);
}
function spawnedAfter(ready, spawn) {
  let resolve = () => {
    return;
  };
  let reject = () => {
    return;
  };
  const result = new Promise((resolved, rejected) => {
    resolve = resolved;
    reject = rejected;
  });
  result.catch(() => {
    return;
  });
  const stream = async function* () {
    try {
      await ready;
      const ended = yield* spawn();
      resolve(ended);
      return ended;
    } finally {
      reject(new Error("cmod: the stream closed before the program ended."));
    }
  }();
  return Object.assign(stream, { result });
}
function locatingPrograms(claude) {
  let folder;
  let names = new Set;
  let downloading;
  const located = (argv) => {
    const [name, ...rest] = argv;
    return folder !== undefined && name !== undefined && (name === "cmod" || names.has(name)) ? [`${folder}/${name}`, ...rest] : argv;
  };
  const waiting = (argv) => argv[0] === "cmod" ? downloading : undefined;
  return {
    claude: {
      ...claude,
      process: {
        run: (argv, init) => {
          const ready = waiting(argv);
          return ready === undefined ? claude.process.run(located(argv), init) : ready.then(() => claude.process.run(located(argv), init));
        },
        spawn: (request) => {
          const ready = waiting(request.argv);
          const spawn = () => claude.process.spawn({ ...request, argv: located(request.argv) });
          return ready === undefined ? spawn() : spawnedAfter(ready, spawn);
        },
        hookEnv: () => claude.process.hookEnv()
      }
    },
    waitFor(download) {
      const current = download.then(() => {
        if (downloading === current)
          downloading = undefined;
      });
      current.catch(() => {
        return;
      });
      downloading = current;
    },
    async refresh() {
      const programs = `${await cmodStore(claude)}/programs`;
      names = new Set((await claude.fs.list(programs).catch(ifMissing([]))).map((entry) => entry.name));
      folder = programs;
    }
  };
}

// node_modules/@cmodjs/core/runtime/agents.js
function catalogPatterns(home, root) {
  return [...agentsFilesOf(home, root), ...basesOf(home, root).flatMap((base) => [`${base}/.agents/roles/*.md`, ...["*.md", "*/AGENT.md", "*/INSTRUCTIONS.md", "*/instructions/*.md"].map((pattern) => `${base}/.agents/agents/${pattern}`)])];
}
function agentsFilesOf(home, root) {
  const folders = [];
  for (let at = root ?? "";at !== ""; at = at.slice(0, at.lastIndexOf("/")))
    folders.unshift(at);
  return [...home === undefined || home === "" ? [] : [`${home}/.agents/AGENTS.md`], ...folders.map((folder) => `${folder}/AGENTS.md`)];
}
var basesOf = (home, root) => [...new Set([root, home].filter((base) => base !== undefined && base !== ""))];

// node_modules/@cmodjs/core/runtime/listing.js
var catalogKinds = ["agents", "roles", "skills", "hooks", "instructions"];
function createListing({ claude, agents, files, places, watches, run, report }) {
  const listeners = { tools: new Set, agents: new Set, roles: new Set, skills: new Set, hooks: new Set, instructions: new Set };
  const watching = {};
  const watchQueue = {};
  const pending = new Set;
  const catalog = async (project = places.projectRoot()) => {
    const read = await agents().list(project);
    for (const error of read.errors)
      report({ id: `agents:${error}`, message: "An agent or role file was skipped", error: new Error(error) });
    return read;
  };
  const agentOf = ({ instructions, ...record }) => {
    const written = typeof instructions === "string" ? [] : instructions;
    const paths = written.map(({ path }) => path);
    return {
      ...record,
      instructions: {
        files: written,
        async read() {
          if (typeof instructions === "string")
            return instructions.trim();
          const found = await files.find(paths);
          return paths.map((path) => (found.find((file) => file.path === path)?.body ?? "").trim()).filter((text) => text !== "").join(`

`);
        },
        onChange: (listener) => paths.length === 0 ? subscribe("agents", listener) : watches.add(paths, () => run(listener))
      }
    };
  };
  const notify = (kind) => {
    if (pending.has(kind))
      return;
    pending.add(kind);
    claude.clock.after(0, () => {
      pending.delete(kind);
      for (const listener of listeners[kind]) {
        Promise.resolve().then(() => run(listener)).catch((error) => report({ id: `${kind}:onChange`, message: `The ${kind}.onChange listener failed`, error }));
      }
    });
  };
  const watchFolders = (kind) => {
    watchQueue[kind] = (watchQueue[kind] ?? Promise.resolve()).then(async () => {
      watching[kind]?.remove();
      watching[kind] = undefined;
      if (listeners[kind].size === 0)
        return;
      const root = places.projectRoot();
      const files = watches.add(catalogPatterns(places.home, root), () => notify(kind));
      const registered = agents().onChange(() => notify(kind));
      watching[kind] = {
        remove() {
          files.remove();
          registered.remove();
        }
      };
    }).catch((error) => report({ id: `${kind}:onChange`, message: `Could not watch the ${kind} files`, error }));
  };
  const isWatched = (kind) => catalogKinds.includes(kind);
  const subscribe = (kind, listener) => {
    listeners[kind].add(listener);
    if (isWatched(kind) && listeners[kind].size === 1)
      watchFolders(kind);
    return {
      remove() {
        listeners[kind].delete(listener);
        if (isWatched(kind) && listeners[kind].size === 0)
          watchFolders(kind);
      }
    };
  };
  return {
    tools: {
      list: async () => (await claude.tool.list()).map(({ name, description, inputSchema }) => ({ name, description, ...inputSchema === undefined ? {} : { inputSchema } })),
      onChange: (listener) => subscribe("tools", listener)
    },
    agents: {
      list: async () => (await catalog()).agents.map(agentOf),
      async get(name, project) {
        const found = (await catalog(project?.path ?? "")).agents.find((agent) => agent.name === name);
        return found === undefined ? null : agentOf(found);
      },
      async register(definitions) {
        await agents().register(claude.plugin.name, [...definitions]);
      },
      onChange: (listener) => subscribe("agents", listener)
    },
    roles: {
      list: async () => (await catalog()).roles,
      onChange: (listener) => subscribe("roles", listener)
    },
    skills: {
      list: async () => (await catalog()).skills,
      async register(skills) {
        await agents().registerSkills(claude.plugin.name, [...skills]);
      },
      onChange: (listener) => subscribe("skills", listener)
    },
    hooks: {
      list: async () => (await catalog()).hooks,
      async register(hooks) {
        await agents().registerHooks(claude.plugin.name, [...hooks]);
      },
      onChange: (listener) => subscribe("hooks", listener)
    },
    instructions: {
      list: async () => (await catalog()).instructions,
      async register(written) {
        await agents().registerInstructions(claude.plugin.name, [...written]);
      },
      onChange: (listener) => subscribe("instructions", listener)
    },
    changed() {
      for (const kind of catalogKinds)
        if (listeners[kind].size > 0)
          watchFolders(kind);
      for (const kind of Object.keys(listeners))
        if (listeners[kind].size > 0)
          notify(kind);
    }
  };
}

// node_modules/@cmodjs/core/runtime/board.js
function createModBoard({ served, session, isPersonActing }) {
  let deciding = 0;
  const asCaller = async () => {
    if (deciding === 0)
      return session();
    return { session: await session(), isDeciding: true };
  };
  const writer = async () => isPersonActing() ? null : await asCaller();
  const proof = ({ epoch, token }) => ({ epoch, token });
  return {
    upload: async ({ data, name, type }) => served().upload(await asCaller(), { data: base64Of(data), name, ...type === undefined ? {} : { type } }),
    download: async (id) => {
      const { data, ...file } = await served().download(await asCaller(), id);
      return { ...file, data: bytesOf(data) };
    },
    post: async (channel, input) => served().post(await writer(), channel, input),
    reply: async (id, input) => served().reply(await writer(), id, input),
    edit: async (id, text, options) => served().edit(await writer(), id, text, options),
    delete: async (id) => served().delete(await writer(), id),
    versions: async (id) => served().versions(id),
    move: async (id, channel) => served().move(await writer(), id, channel),
    label: async (id, change) => served().label(await writer(), id, change),
    react: async (id, emoji, options) => served().react(await writer(), id, emoji, options),
    schedule: async (target, input) => served().schedule(await asCaller(), target, input),
    schedules: async (query) => served().schedules(await asCaller(), query),
    cancelSchedule: async (id) => served().cancelSchedule(await asCaller(), id),
    pauseSchedule: async (id) => served().pauseSchedule(await asCaller(), id),
    resumeSchedule: async (id) => served().resumeSchedule(await asCaller(), id),
    editSchedule: async (id, changes) => served().editSchedule(await asCaller(), id, changes),
    thread: async (id, range) => served().thread(await asCaller(), id, range),
    threads: async (query) => served().threads(await asCaller(), query),
    typing: async (thread) => served().typing(await writer(), thread),
    channels: async (query) => served().channels(await asCaller(), query),
    profile: async (change) => served().profile(await writer(), change),
    createChannel: async (path, options) => served().createChannel(await writer(), path, options),
    renameChannel: async (path, to) => served().renameChannel(await writer(), path, to),
    archiveChannel: async (path) => served().archiveChannel(await writer(), path),
    unarchiveChannel: async (path) => served().unarchiveChannel(await writer(), path),
    deleteChannel: async (path) => served().deleteChannel(await writer(), path),
    tasks: {
      create: async (target, input) => served().tasksCreate(await asCaller(), target, input),
      list: async (query) => served().tasksList(await asCaller(), query),
      claim: async (target, options) => served().tasksClaim(await asCaller(), target, options),
      renew: async (claim, lease) => served().tasksRenew(await asCaller(), claim.task.id, proof(claim), lease),
      release: async (claim) => served().tasksRelease(await asCaller(), claim.task.id, proof(claim)),
      complete: async (target, result) => served().tasksComplete(await asCaller(), typeof target === "string" ? target : target.task.id, typeof target === "string" ? undefined : proof(target), result),
      fail: async (claim, reason) => served().tasksFail(await asCaller(), claim.task.id, proof(claim), reason),
      block: async (target, given, options) => {
        const id = typeof target === "string" ? target : target.task.id;
        const held = typeof target === "string" ? {} : { proof: proof(target) };
        return typeof given === "string" ? served().tasksBlock(await asCaller(), id, given, { ...options, ...held }) : served().tasksBlockedBy(await asCaller(), id, { by: given.by, ...held });
      },
      unblock: async (id, options) => served().tasksUnblock(await asCaller(), id, options),
      cancel: async (id, reason) => served().tasksCancel(await asCaller(), id, reason),
      reopen: async (id, reason) => served().tasksReopen(await asCaller(), id, reason),
      assign: async (id, actor) => served().tasksAssign(await asCaller(), id, actor)
    },
    inbox: {
      items: async (query) => served().inboxItems(await asCaller(), query),
      mark: async (id, options) => served().inboxMark(await asCaller(), id, options),
      markAll: async () => served().inboxMarkAll(await asCaller()),
      catchUp: async (options) => served().inboxCatchUp(await asCaller(), options),
      pause: async (until) => served().inboxPause(await asCaller(), until),
      level: async (channel, level) => served().inboxLevel(await asCaller(), channel, level),
      snooze: async (id, until) => served().inboxSnooze(await asCaller(), id, until),
      done: async (id) => served().inboxDone(await asCaller(), id),
      save: async (id) => served().inboxSave(await asCaller(), id),
      unsave: async (id) => served().inboxUnsave(await asCaller(), id),
      settings: async () => served().inboxSettings(await asCaller()),
      follow: async (target) => served().inboxFollow(await asCaller(), target),
      unfollow: async (id) => served().inboxUnfollow(await asCaller(), id)
    },
    labels: async () => served().labels(await asCaller()),
    poll: async (query) => served().poll(await asCaller(), query),
    onEvent: (...args) => served().onEvent(...args),
    beforeCall: (matcher, listener, options) => served().beforeCall(matcher, async (call, signal) => {
      deciding += 1;
      try {
        return await listener(call, signal);
      } finally {
        deciding -= 1;
      }
    }, options),
    beforePost: (...args) => {
      const hasMatcher = typeof args[1] === "function";
      const listener = hasMatcher ? args[1] : args[0];
      const own = async (write, signal) => write.session === await session() ? listener(write, signal) : undefined;
      return served().beforePost(...hasMatcher ? [args[0], own, args[2]] : [own, args[1]]);
    }
  };
}
function base64Of(bytes) {
  let text = "";
  for (let at = 0;at < bytes.length; at += 32768)
    text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(text);
}
function bytesOf(base64) {
  const text = atob(base64);
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

// node_modules/@cmodjs/core/runtime/artifacts.js
function createModArtifacts({ served, session, isPersonActing }) {
  const writer = async () => isPersonActing() ? null : await session();
  return {
    publish: async ({ data, name }, options) => served().artifactPublish(await writer(), { data: base64Of(data), name, ...options }),
    get: (id) => ({
      read: async (options) => (await served().artifactRead(await session(), id, options)).text,
      versions: async () => served().artifactVersions(await session(), id),
      delete: async () => void await served().artifactDelete(await writer(), id)
    }),
    list: async () => served().artifacts(await session()),
    onPublish: (listener) => served().onEvent({ type: "artifact.published" }, (event) => listener({ id: event.payload["id"], title: event.payload["title"], type: event.payload["type"], version: event.payload["version"] }))
  };
}

// node_modules/@cmodjs/core/runtime/metadata.js
import { resolve as resolve3 } from "./cmod-vendor.js";
var updateTries = 5;
function resolvedPath(path, places) {
  const configured = /^~\/\.claude(?=\/|$)/.exec(path);
  if (configured !== null && places.configRoot !== undefined)
    return resolve3(`${places.configRoot}${path.slice(configured[0].length)}`);
  const prefix = homePrefix.exec(path)?.[0];
  if (prefix !== undefined) {
    if (places.home === undefined)
      throw new Error(`${path} starts with ${prefix}, and HOME is not set. Start Claude Code with HOME set.`);
    return resolve3(expandHome(path, places.home, places.configRoot));
  }
  return path.startsWith("/") ? resolve3(path) : resolve3(places.projectRoot(), path);
}
function createModFiles({ name, served, places, report }) {
  const logged = new Set;
  const ownOf = (metadata) => {
    const own = metadata[name];
    return isEntries(own) ? own : {};
  };
  return {
    async find(glob) {
      const patterns = (typeof glob === "string" ? [glob] : glob).map((pattern) => resolvedPath(pattern, places));
      const found = await served().find([...patterns]);
      return found.map(({ path, name: declared, description, body, metadata, data, error, errorLine }) => {
        if (error !== undefined && errorLine !== undefined && !logged.has(error))
          report({ id: `metadata:${path}`, message: `Skips the metadata of ${path}`, description: error });
        if (error !== undefined)
          logged.add(error);
        return {
          path,
          ...declared === undefined ? {} : { name: declared },
          ...description === undefined ? {} : { description },
          ...body === undefined ? {} : { body },
          metadata: ownOf(metadata),
          data,
          ...error === undefined ? {} : { error }
        };
      });
    },
    async read(path) {
      const { metadata } = await served().read(resolvedPath(path, places)).catch((error) => {
        throw new Error(`${name}: ${messageOf(error)}`, { cause: error });
      });
      return ownOf(metadata);
    },
    async update(path, change) {
      const given = resolvedPath(path, places);
      for (let tries = 1;tries <= updateTries; tries += 1) {
        const { metadata, signature } = await served().read(given).catch((error) => {
          throw new Error(`${name}: ${messageOf(error)}`, { cause: error });
        });
        const kept = metadata[name];
        const next = change(kept === undefined ? undefined : structuredClone(kept));
        if (JSON.stringify(next) === JSON.stringify(kept))
          return;
        const { isWritten } = await served().write(given, name, next === undefined ? null : JSON.parse(JSON.stringify(next)), signature);
        if (isWritten)
          return;
      }
      throw new Error(`${name}: ${given} changed ${updateTries} times while ${name} updated its metadata, so ${name} left it as it was.`);
    }
  };
}
function isEntries(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// node_modules/@cmodjs/core/options.js
var optionKey = /^[A-Za-z_]\w*$/;
function checkOptions(name, options) {
  for (const [key, declared] of Object.entries(options)) {
    const at = `${name}: options.${key}`;
    if (!optionKey.test(key))
      throw new Error(`${at} is not an option name. Use letters, digits, and _, starting with a letter, as Claude Code passes each option on as CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}.`);
    if (declared.title.trim() === "")
      throw new Error(`${at} needs a title, the label /config shows.`);
    if (declared.type === "choice" && (declared.choices ?? []).length === 0)
      throw new Error(`${at} is a choice with no choices. Give option.choice(['a', 'b'], { ... }).`);
    if (declared.type === "choice" && declared.default !== undefined && !(declared.choices ?? []).includes(declared.default))
      throw new Error(`${at} defaults to ${String(declared.default)}, which is not one of its choices: ${(declared.choices ?? []).join(", ")}.`);
  }
  return options;
}
function projectOptionsOf(name, declared, text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (error) {
    return { values: {}, ignored: [`is not JSON (${messageOf(error)}). Fix the file; ${name} uses its other options until then.`] };
  }
  if (!isObject(file))
    return { values: {}, ignored: ['is not a JSON object. Write one, such as { "branch": "main" }.'] };
  const values = {};
  const ignored = [];
  for (const [key, value] of Object.entries(file)) {
    const option = declared[key];
    if (option === undefined)
      ignored.push(`sets ${key}, which ${name} does not declare. ${Object.keys(declared).length === 0 ? "Remove it." : `Remove it, or use one of: ${Object.keys(declared).join(", ")}.`}`);
    else if (option.type === "secret")
      ignored.push(`sets ${key}, a secret, and a project file is committed for everyone to read. Remove it. ${secretFix}`);
    else {
      const misfit = fitsOption(option, value);
      if (misfit === undefined)
        values[key] = value;
      else
        ignored.push(`sets ${key} to ${JSON.stringify(value)}, and ${option.title} ${misfit}.`);
    }
  }
  return { values, ignored };
}
function isUnset(value) {
  return value === undefined || value === "" || Array.isArray(value) && value.length === 0;
}
function fitsOption(declared, value) {
  const type = declared.type;
  if (type === "toggle")
    return typeof value === "boolean" ? undefined : "takes true or false";
  if (type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value))
      return "takes a number";
    if (declared.min !== undefined && value < declared.min)
      return `takes ${declared.min} or more`;
    if (declared.max !== undefined && value > declared.max)
      return `takes ${declared.max} or less`;
    return;
  }
  if (type === "list")
    return Array.isArray(value) && value.every((item) => typeof item === "string") ? undefined : "takes a list of text";
  if (typeof value !== "string")
    return "takes text";
  if (type === "choice" && !(declared.choices ?? []).includes(value))
    return `takes one of: ${(declared.choices ?? []).join(", ")}`;
  return;
}

// node_modules/@cmodjs/core/ui/elements.js
var tableFacts = new WeakMap;
var plainTerminal = { hasNerdFont: false, theme: "dark" };
var keyedDrawnIn;
function drawnIn() {
  return drawing?.drawnIn ?? keyedDrawnIn ?? plainTerminal;
}
var unbuilt = Symbol("an element built outside a render");
var drawing;
var lowerings = new Map;
function hostComponent(name, canonical, lower) {
  lowerings.set(name, lower);
  return (props) => elementNamed(name, canonical(props));
}
function elementNamed(name, props) {
  return drawing === undefined ? { [unbuilt]: { name, props } } : build(drawing, name, props);
}
function drawWith(table, draw, markdown) {
  const outer = drawing;
  const current = { table, markdown, drawnIn: tableFacts.get(table) ?? plainTerminal };
  drawing = current;
  try {
    const drawn = built(current, draw());
    return drawn === dropped ? build(current, "Box", {}) : drawn;
  } finally {
    drawing = outer;
  }
}
function element(name) {
  return (props) => elementNamed(name, props);
}
var dropped = Symbol("an element its app does not draw");
function build(current, name, props) {
  const lower = lowerings.get(name);
  if (lower !== undefined)
    return lower(props);
  const { fallback, ...rest } = props;
  const draw = current.table[name];
  const isMarkdown = name === "Markdown" && current.markdown !== undefined;
  if (draw === undefined && !isMarkdown)
    return fallback === undefined || fallback === "drop" ? dropped : built(current, fallback);
  const children = "children" in rest ? built(current, rest.children) : undefined;
  const ready = "children" in rest ? { ...rest, children: children === dropped ? [] : children } : rest;
  if (isMarkdown)
    return current.markdown(ready);
  return draw(ready);
}
function built(current, value) {
  if (Array.isArray(value))
    return value.map((child) => built(current, child)).filter((child) => child !== dropped);
  if (typeof value !== "object" || value === null || !(unbuilt in value))
    return value;
  const { name, props } = value[unbuilt];
  return build(current, name, props);
}
function drawnAs(facts, draw) {
  const outerDrawnIn = keyedDrawnIn;
  keyedDrawnIn = facts;
  try {
    return draw();
  } finally {
    keyedDrawnIn = outerDrawnIn;
  }
}
function drawKeyed(keyPrefix, draw) {
  const outer = drawing;
  const outerDrawnIn = keyedDrawnIn;
  keyedDrawnIn = outer?.drawnIn ?? keyedDrawnIn;
  drawing = undefined;
  try {
    return keyed(draw(), keyPrefix);
  } finally {
    drawing = outer;
    keyedDrawnIn = outerDrawnIn;
  }
}
function keyed(value, keyPrefix) {
  if (Array.isArray(value))
    return value.map((each) => keyed(each, keyPrefix));
  if (typeof value !== "object" || value === null || !(unbuilt in value))
    return value;
  const { name, props } = value[unbuilt];
  const prefixed = Object.fromEntries(Object.entries(props).map(([field, each]) => [field, field === "key" && typeof each === "string" ? `${keyPrefix}${each}` : keyed(each, keyPrefix)]));
  return { [unbuilt]: { name, props: prefixed } };
}
var elementKey = "$cmodElement";
var handlerKey = "$cmodHandler";
function elementData(value, numberOf) {
  if (typeof value === "function")
    return { [handlerKey]: numberOf(value) };
  if (Array.isArray(value))
    return value.map((each) => elementData(each, numberOf));
  if (typeof value !== "object" || value === null)
    return value;
  if (unbuilt in value) {
    const { name, props } = value[unbuilt];
    if (name === "Client")
      throw new Error("Client draws only in panes and styles.");
    return { [elementKey]: name, props: elementData(props, numberOf) };
  }
  if (Object.getPrototypeOf(value) !== Object.prototype)
    throw new Error("a widget draws only the elements of ui/elements.js and ui/components.js, text, numbers, and plain objects.");
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, elementData(each, numberOf)]));
}
function elementOf(data, keyPrefix, press) {
  if (Array.isArray(data))
    return data.map((each) => elementOf(each, keyPrefix, press));
  if (typeof data !== "object" || data === null)
    return data;
  const fields = data;
  if (typeof fields[handlerKey] === "number") {
    const handler = fields[handlerKey];
    return (...args) => press(handler, JSON.parse(JSON.stringify(args)));
  }
  const name = fields[elementKey];
  if (name === undefined)
    return Object.fromEntries(Object.entries(fields).map(([key, each]) => [key, elementOf(each, keyPrefix, press)]));
  if (typeof name !== "string" || !(Object.hasOwn(constructors, name) || lowerings.has(name)))
    throw new Error(`a widget drew ${String(name)}, which is not an element of ui/elements.js or ui/components.js.`);
  const props = elementOf(fields["props"], keyPrefix, press);
  const keyed = typeof props["key"] === "string" ? { ...props, key: `${keyPrefix}${props["key"]}` } : props;
  return Object.hasOwn(constructors, name) ? constructors[name](keyed) : elementNamed(name, keyed);
}
var focusable = new Set(["Button", "Input", "Select"]);
function drawsFocusable(data, key) {
  if (typeof data !== "object" || data === null)
    return false;
  if (Array.isArray(data))
    return data.some((each) => drawsFocusable(each, key));
  const fields = data;
  const props = fields["props"];
  if (focusable.has(fields[elementKey]) && props?.["key"] === key)
    return true;
  return Object.values(fields).some((each) => drawsFocusable(each, key));
}
var claudeCodeKinds = {
  terminal: ["Box", "Text", "Button", "Input", "Select", "Link", "Code", "Markdown", "Progress", "Client", "Raster", "Image"],
  desktop: ["Box", "Text", "Button", "Input", "Select", "Svg", "Link", "Code", "Markdown", "Progress", "Client", "Shader", "Image"],
  mobile: ["Box", "Text", "Button", "Input", "Select", "Svg", "Link", "Code", "Markdown", "Progress", "Shader", "Image"],
  vscode: ["Box", "Text", "Button", "Input", "Select", "Svg", "Link", "Code", "Markdown", "Progress", "Image"]
};
var claudeCodeHotkeys = /^[0-9a-z!-/:-@[-`{-~]$/;
function forClaudeCode(given, surface, open, facts = {}) {
  const kinds = claudeCodeKinds[surface];
  const table = Object.fromEntries(Object.entries(given).filter(([kind]) => kinds.includes(kind)));
  const { Button: button, Link: link, Image: image, Svg: svg, Raster: raster } = table;
  const opening = (draw) => (given) => {
    const { hotkey, ...unkeyed } = given;
    const props = typeof hotkey === "string" && claudeCodeHotkeys.test(hotkey) ? given : unkeyed;
    const { href, ...rest } = props;
    if (typeof href !== "string")
      return draw(props);
    const { label, children } = rest;
    const hasChildren = children !== undefined && !(Array.isArray(children) && children.length === 0);
    if (surface !== "terminal" && href.startsWith("https:") && link !== undefined)
      return link({ href, ...typeof label === "string" ? { label } : {}, ...hasChildren ? { children } : {} });
    return draw({ ...rest, onPress: (press) => open(href, press) });
  };
  const named = (draw) => ({ label, ...rest }) => draw({ alt: label, ...rest });
  const resolved = {
    ...table,
    ...button === undefined ? {} : { Button: opening(button) },
    ...image === undefined ? {} : { Image: named(image) },
    ...svg === undefined ? {} : { Svg: named(svg) },
    ...raster === undefined ? {} : { Raster: ({ label, ...rest }) => raster(rest) }
  };
  tableFacts.set(resolved, surface === "terminal" ? { ...plainTerminal, ...facts } : plainTerminal);
  return resolved;
}
var Box = element("Box");
var Text = element("Text");
var Button = element("Button");
var Link = element("Link");
var Code = element("Code");
var Markdown = element("Markdown");
var Input = element("Input");
var Select = element("Select");
var Image = element("Image");
var Svg = element("Svg");
var Raster = element("Raster");
var Client = element("Client");
var constructors = { Box, Text, Button, Link, Code, Markdown, Input, Select, Image, Svg, Raster };

// node_modules/@cmodjs/core/runtime/buttons.js
function filledButton({ key, label, hotkey, variant = "secondary", onPress }) {
  const isPrimary = variant === "primary";
  return Button({
    plain: true,
    key,
    label,
    variant,
    ...hotkey === undefined ? {} : { hotkey },
    onPress,
    children: Text({ backgroundColor: isPrimary ? "claude" : "userMessageBackground", color: isPrimary ? "inverseText" : "text", bold: isPrimary, children: ` ${label} ` })
  });
}

// node_modules/@cmodjs/core/ui/areas.js
var Working = "working";
var TurnEnd = "turnEnd";

// node_modules/@cmodjs/core/ui/resources.js
function resourceHost(uri) {
  return /^ui:\/\/([^/]+)\//.exec(uri)?.[1];
}

// node_modules/@cmodjs/core/ui/panes.js
var partId = /^[A-Za-z0-9_-]{1,64}$/;
var sizeKeys = ["columns", "rows"];
function checkPart(name, kind, id, title, takenBy) {
  if (!partId.test(id))
    throw new Error(`${name}: "${id}" is not a ${kind} id. Use 1 to 64 letters, digits, "_", or "-".`);
  if (title.trim() === "")
    throw new Error(`${name}: the ${kind} "${id}" needs a title, the label its tab shows.`);
  if (takenBy !== undefined)
    throw new Error(`${name}: the ${takenBy} "${id}" is already added. Give the ${kind} another id.`);
}
function checkPane(name, pane, takenBy) {
  checkPart(name, "pane", pane.id, pane.title, takenBy);
  for (const key of sizeKeys) {
    const size = pane[key];
    if (typeof size !== "function" && size !== undefined && (!Number.isInteger(size) || size <= 0))
      throw new Error(`${name}: the pane "${pane.id}" has ${key} ${size}. Use a whole number above 0, or leave it out.`);
  }
}

// node_modules/@cmodjs/core/ui/styles.js
var ToolGroup = "toolGroup";
var ToolProgress = "toolProgress";
var CommandOutput = "commandOutput";
var AskUserQuestion = "askUserQuestion";
var components = {
  prompt: "UserMessage",
  reply: "AssistantMessage",
  toolCall: "ToolUse",
  toolResult: "ToolResult",
  notice: "InfoNotice",
  [ToolGroup]: "ToolGroup",
  [ToolProgress]: "ToolProgress",
  [CommandOutput]: "CommandOutput",
  [AskUserQuestion]: "AskUserQuestion",
  [Working]: "Spinner",
  [TurnEnd]: "TurnDuration"
};
var modComponents = ["AbovePrompt", "Pane", ...new Set(Object.values(components))];
function componentOf(kind) {
  return typeof kind === "string" && Object.hasOwn(components, kind) ? components[kind] : undefined;
}
function nameOf(kind) {
  return typeof kind === "string" ? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}` : kind.name;
}

// node_modules/@cmodjs/core/session/context/turn/message/note.js
var Note = "note";
var modNoteBlock = new RegExp(`<(${pluginName.source.slice(1, -1)})_mod>\\n([\\s\\S]*?)\\n</\\1_mod>`, "g");
function modNote(mod, text) {
  return `<${mod}_mod>
${text}
</${mod}_mod>`;
}

// node_modules/@cmodjs/core/session/subagent.js
var Subagent = "task";
var SubagentStart = "taskStart";
var SubagentEnd = "taskEnd";

// node_modules/@cmodjs/core/session/context/turn/message/sender.js
var Person = "person";
var Mod = "mod";
var Schedule = "schedule";
var Channel = "channel";
var Sdk = "sdk";
var Engine = "engine";
var personOrigins = ["human", "composer", "bridge", "slack-ping"];
var sessionOrigins = ["peer", "peer-send-message", "coordinator", "projects-relay", "observer", "observer-activity"];
function senderOf(origin, isInTask) {
  const fields = isObject(origin) ? origin : {};
  const kind = typeof fields["kind"] === "string" ? fields["kind"] : undefined;
  if (kind === undefined)
    return { type: isInTask ? Subagent : Person };
  if (personOrigins.includes(kind))
    return { type: Person };
  if (sessionOrigins.includes(kind))
    return { type: "session" };
  if (kind === "auto-continuation")
    return { type: Engine };
  if (kind === "plugin" && typeof fields["name"] === "string")
    return { type: Mod, name: fields["name"], ...fields["asUser"] === true ? { as: Person } : {} };
  if (kind === "scheduled-trigger")
    return { type: Schedule };
  if (kind === "channel" && typeof fields["server"] === "string")
    return { type: Channel, name: fields["server"] };
  if (kind === "sdk")
    return { type: Sdk };
  if (kind === "task-notification")
    return { type: Subagent };
  return { type: isInTask ? Subagent : Person };
}

// node_modules/@cmodjs/core/session/session.js
var Session = "session";
var Mail = "mail";
var Send = "send";
var Offer = "offer";
var sessionEvents = {
  Message: "message",
  Prompt: "prompt",
  Note: "note",
  Reply: "reply",
  ToolCall: "toolCall",
  ToolResult: "toolResult",
  Skill: "skill",
  InstructionFile: "instructionFile",
  AttachedFile: "attachedFile",
  Notice: "notice",
  ContextStart: "contextStart",
  ContextEnd: "contextEnd",
  TurnStart: "turnStart",
  TurnEnd: "turnEnd",
  SubagentStart: "taskStart",
  SubagentEnd: "taskEnd",
  UsageChange: "usageChange",
  Mail: "mail",
  Send: "send",
  Offer: "offer"
};
var beforeEvents = ["Prompt", "Note", "Skill", "InstructionFile", "AttachedFile", "Reply", "ToolCall", "ToolResult", "Notice", "SubagentStart", "TurnEnd", "ContextEnd", "Mail", "Send", "Offer"];
var processEvents = {
  ProjectSetup: { on: "Setup", before: "Setup" },
  SessionStart: { on: "SessionStart", before: "SessionStart" },
  SessionEnd: { on: "SessionEnd" },
  ModelChange: { on: "PostModelSwitch", before: "PreModelSwitch" },
  CwdChange: { on: "CwdChanged" },
  DirectoryAdd: { on: "DirectoryAdded" },
  WorktreeCreate: { on: "WorktreeCreate", before: "WorktreeCreate" },
  WorktreeRemove: { on: "WorktreeRemove" },
  Notification: { on: "Notification" },
  Elicitation: { on: "Elicitation", before: "Elicitation" },
  ElicitationResponse: { on: "ElicitationResult", before: "ElicitationResult" },
  PermissionCheck: { on: "tool.check", before: "tool.check" },
  PermissionRequest: { on: "PermissionRequest", before: "PermissionRequest" },
  PermissionDenial: { on: "PermissionDenied", before: "PermissionDenied" },
  ToolBatch: { on: "PostToolBatch", before: "PostToolBatch" },
  TodoCreate: { on: "TaskCreated", before: "TaskCreated" },
  TodoComplete: { on: "TaskCompleted", before: "TaskCompleted" },
  ReplyDisplay: { on: "MessageDisplay", before: "MessageDisplay" }
};

// node_modules/@cmodjs/core/utils/matcher.js
function matches(value, matcher) {
  if (matcher instanceof RegExp)
    return value !== undefined && value !== null && matcher.test(String(value));
  if (Array.isArray(matcher))
    return matcher.some((each) => matches(value, each));
  if (typeof matcher !== "object" || matcher === null)
    return value === matcher;
  if (Array.isArray(value))
    return value.some((each) => matches(each, matcher));
  if (typeof value !== "object" || value === null)
    return false;
  return Object.entries(matcher).every(([key, wanted]) => wanted === undefined || matches(value[key], wanted));
}
function sentMatcher(matcher) {
  if (matcher instanceof RegExp)
    return { regexp: matcher.source, flags: matcher.flags };
  if (Array.isArray(matcher))
    return matcher.map(sentMatcher);
  if (typeof matcher !== "object" || matcher === null)
    return matcher;
  return Object.fromEntries(Object.entries(matcher).filter(([, value]) => value !== undefined).map(([key, value]) => [key, sentMatcher(value)]));
}

// node_modules/@cmodjs/core/session/context/context.js
var ContextStart = "contextStart";
var ContextEnd = "contextEnd";

// node_modules/@cmodjs/core/session/context/turn/message/tool-call.js
var ToolCall = "toolCall";

// node_modules/@cmodjs/core/session/context/turn/message/tool-result.js
var ToolResult = "toolResult";

// node_modules/@cmodjs/core/session/context/turn/message/message.js
var Message = "message";
var mailBlocks = new RegExp(`<${mailTag} [^]*</${mailTag}>`);

// node_modules/@cmodjs/core/session/context/turn/turn.js
var TurnStart = "turnStart";
var TurnEnd2 = "turnEnd";

// node_modules/@cmodjs/core/session/conversation.js
var GoalChange = "goalChange";
var searchLimit = 50;

// node_modules/@cmodjs/core/runtime/tool-calls.js
function toolCalls(claude, router) {
  let mainAgentType;
  const agentIds = new Map;
  const noteAgent = (e) => {
    if (e.agent_id === undefined)
      mainAgentType = e.agent_type;
  };
  router.add("classic.SessionStart", (e, next) => {
    noteAgent(e);
    return next(e);
  });
  router.add("classic.UserPromptSubmit", (e, next) => {
    noteAgent(e);
    return next(e);
  });
  router.add("tool.call", async (e, next) => {
    if (e.agentId === undefined)
      return next(e);
    agentIds.set(e.tool_use_id, e.agentId);
    try {
      return await next(e);
    } finally {
      agentIds.delete(e.tool_use_id);
    }
  });
  return {
    async agentOf(toolUseId) {
      const agentId = toolUseId === undefined ? undefined : agentIds.get(toolUseId);
      const agentType = agentId === undefined ? mainAgentType : (await claude.agent.list()).find((agent) => agent.id === agentId)?.type;
      return { ...agentId === undefined ? {} : { agentId }, ...agentType === undefined ? {} : { agentType } };
    }
  };
}

// node_modules/@cmodjs/core/runtime/before.js
import { resolve as resolve4 } from "./cmod-vendor.js";
function withAnswer(change, answer) {
  if (change.type === Message && answer.output !== undefined && change.message.type === ToolResult)
    return { ...change, message: { ...change.message, output: answer.output } };
  if (change.type === Message && answer.text !== undefined)
    return { ...change, message: { ...change.message, text: answer.text } };
  if (change.type === Message && answer.input !== undefined && change.message.type === ToolCall)
    return { ...change, message: { ...change.message, input: answer.input } };
  if (change.type === Mail || change.type === Send)
    return { ...change, mail: { ...change.mail, ...answer.text === undefined ? {} : { text: answer.text }, ...answer.type === undefined ? {} : { type: answer.type }, ...answer.from === undefined ? {} : { from: answer.from } } };
  if (change.type === SubagentStart) {
    const { agentType, model } = answer.owner ?? {};
    return { ...change, task: { ...change.task, ...answer.title === undefined ? {} : { title: answer.title }, ...agentType === undefined ? {} : { agentType }, ...model === undefined ? {} : { model } } };
  }
  return change;
}
var methodOf = (prefix, event) => `${prefix}${Object.entries(sessionEvents).find(([, each]) => each === event)?.[0] ?? event}`;
var beforeAnswerKeys = {
  prompt: ["text", "note", "title", "refuse"],
  note: ["text"],
  skill: ["text"],
  instructionFile: ["text", "refuse"],
  attachedFile: ["text", "refuse"],
  reply: ["text"],
  toolCall: ["input", "result", "refuse", "note"],
  toolResult: ["output", "isError", "note"],
  notice: ["text"],
  taskStart: ["prompt", "title", "owner", "isAsync", "refuse"],
  turnEnd: ["refuse", "note"],
  contextEnd: ["refuse", "summary"],
  mail: ["text", "type", "session", "refuse", "discard"],
  send: ["text", "type", "from", "refuse"],
  offer: ["refuse"]
};
function foldBefore(event, change, askers, report) {
  return foldAnswers(methodOf("before", event), beforeAnswerKeys[event], ["refuse", "discard", "result", "session"], change, askers, report, withAnswer);
}
function takenAnswer(method, takes, answer) {
  if (answer === undefined || answer === null || answer === false)
    return;
  if (typeof answer !== "object" || Array.isArray(answer))
    throw new Error(`it answered ${JSON.stringify(answer)}, but ${method} takes an object or nothing: ${takes.map((key) => `{ ${key} }`).join(", ") || "no answer"}.`);
  const unread = Object.keys(answer).filter((key) => !takes.includes(key));
  if (unread.length > 0)
    throw new Error(`it answered ${unread.join(" and ")}, which ${method} does not take. It takes ${takes.map((key) => `{ ${key} }`).join(", ") || "no answer"}.`);
  return answer;
}
async function foldAnswers(method, takes, ends, change, askers, report, applied = (same) => same) {
  let latest = change;
  let result;
  for (const ask of askers) {
    try {
      const answer = takenAnswer(method, takes, await ask(latest));
      if (typeof answer !== "object" || answer === null)
        continue;
      const given = answer;
      const notes = [result?.["note"], given["note"]].filter((note) => typeof note === "string");
      result = { ...result, ...given, ...notes.length === 0 ? {} : { note: notes.join(`

`) } };
      if (ends.some((key) => given[key] !== undefined))
        return result;
      latest = applied(latest, answer);
    } catch (error) {
      report(error);
    }
  }
  return result;
}

// node_modules/@cmodjs/core/runtime/claude-code-process.js
function processOf(data) {
  if (data.process === undefined)
    return;
  const { pid, startedAt } = data.process;
  const jobs = data.process.jobs ?? [];
  return {
    id: data.process.id ?? ProcessId.of(pid, startedAt),
    pid,
    startedAt,
    status: data.process.status ?? "starting",
    ...data.process.statusSince === undefined ? {} : { statusSince: data.process.statusSince },
    jobs,
    hasBackgroundWork: jobs.length > 0 || data.process.hasBackgroundWork === true,
    runner: data.process.runner ?? { kind: "detached" },
    isOwned: data.process.isOwned === true
  };
}

// node_modules/@cmodjs/core/runtime/release-policy.js
var defaultReleasePolicy = { idleAfterMs: 86400000, holdWhileShownMs: 90000, maxBackgroundHoldMs: 14400000, restingAfterMs: 300000 };

// node_modules/@cmodjs/core/runtime/sessions.js
var sessionMark = Symbol.for("cmod.session");
var conversationMethods = {
  sessions: "cmod:sessions",
  session: "cmod:session",
  search: "cmod:search",
  messages: "cmod:messages",
  turns: "cmod:turns",
  contexts: "cmod:contexts",
  tasks: "cmod:tasks",
  goal: "cmod:goal",
  mail: "cmod:mail",
  updateGoal: "cmod:updateGoal",
  subscribe: "cmod:subscribe",
  subscribeSession: "cmod:subscribeSession",
  watchBefore: "cmod:watchBefore",
  invalidateOffers: "cmod:invalidateOffers",
  hold: "cmod:hold",
  act: "cmod:act",
  changed: "cmod:changed",
  before: "cmod:before",
  reply: "cmod:reply",
  cancel: "cmod:cancel",
  sessionColor: "cmod:sessionColor",
  sessionMetadata: "cmod:sessionMetadata",
  currentSession: "cmod:currentSession",
  harnesses: "cmod:harnesses",
  start: "cmod:start",
  starter: "cmod:starter"
};
var sessionFields = { id: true, agent: true, instance: true, title: true, color: true, project: true, cwd: true, model: true, parent: true, startedBy: true, openedBy: true, isHeadless: true, metadata: true, startedAt: true, lastAt: true, forkedFrom: true, isRunning: true, pinned: true, resting: true, activity: true, agentType: true, repository: true, repositoryUrl: true, root: true, effort: true, profile: true, contextPercent: true, visitedAt: true, device: true, waitingFor: true, lastTurn: true, openCall: true, restore: true, task: true };
async function commandsOf(claude) {
  return (await claude.command.list()).map(({ name, description, source, plugin }) => ({ name, description, source, ...plugin === undefined ? {} : { plugin } }));
}
async function usageOf(claude) {
  const [model, usage] = await Promise.all([claude.session.model(), claude.session.usage()]);
  const { tokens, window, percent } = usage.context;
  const rateLimits = usage.rateLimits.map(({ kind, percentUsed, resetsAt }) => ({ type: kind, percent: percentUsed, ...resetsAt === undefined ? {} : { resetsAt } }));
  return { model, contextWindow: { ...tokens === undefined ? {} : { tokenCount: tokens }, size: window, ...percent === undefined ? {} : { percent } }, rateLimits, ...usage.cost === undefined ? {} : { cost: { usd: usage.cost.usd } } };
}
function payloadOf(change) {
  if (change.type === Message)
    return change.message;
  if ("turn" in change)
    return change.turn;
  if ("context" in change)
    return change.context;
  if ("task" in change) {
    const { id, title, agentType, model, openedBy, openedAt, closedAt, isBackground, forkedFrom } = change.task;
    const owner = { id, title, ...agentType === undefined ? {} : { agentType }, ...model === undefined ? {} : { model }, ...forkedFrom === undefined ? {} : { forkedFrom }, startedAt: openedAt };
    return { id, title, openedBy, openedAt, ...closedAt === undefined ? {} : { closedAt }, ...isBackground === true ? { isBackground } : {}, owner };
  }
  if ("usage" in change)
    return change.usage;
  if ("mail" in change)
    return change.mail;
  if ("offer" in change)
    return change.offer;
  return change.goal;
}
function isHeardBy(event, matcher, change) {
  const named = change.type === Message ? event === Message || event === change.message.type : event === change.type;
  return named && (matcher === undefined || matches(payloadOf(change), matcher));
}
function ownedSession(data) {
  return data.id === unsavedTask ? noSession : SessionId.parse(data.id);
}
function taskOfChange(change) {
  if (change.type === Message)
    return change.message.task;
  if (change.type === SubagentStart || change.type === SubagentEnd)
    return change.task.id === "" ? change.task.parent : change.task.id;
  if (change.type === TurnStart || change.type === TurnEnd2)
    return change.turn.prompt.task;
  if (change.type === ContextStart || change.type === ContextEnd)
    return change.context.task;
  if (change.type === GoalChange)
    return change.goal.task;
  if (change.type === Offer)
    return change.offer.task;
  return;
}
function ownerOfChange(change) {
  if (change.type === SubagentStart || change.type === SubagentEnd)
    return change.task.parent;
  return taskOfChange(change);
}
function contextOfChange(change) {
  if (change.type === Message)
    return change.message.context;
  if (change.type === TurnStart || change.type === TurnEnd2)
    return change.turn.context;
  if (change.type === ContextStart || change.type === ContextEnd)
    return change.context.number;
  if (change.type === SubagentStart || change.type === SubagentEnd)
    return change.task.context;
  return;
}
function isInScope(scope, session, change, isUnder) {
  if (scope.session !== undefined && scope.session !== session)
    return false;
  const task = taskOfChange(change);
  if (scope.isAgent === true)
    return (change.type === SubagentStart || change.type === SubagentEnd ? change.task.parent : task) === scope.task;
  if (scope.task !== undefined && (task === undefined || !isUnder(task, scope.task)))
    return false;
  if (scope.context !== undefined && (contextOfChange(change) !== scope.context || ownerOfChange(change) !== scope.task))
    return false;
  if (scope.turn === undefined)
    return true;
  if (change.type === Message)
    return change.message.turn === scope.turn;
  return (change.type === TurnStart || change.type === TurnEnd2) && change.turn.prompt.id === scope.turn;
}
function withoutPermissionCheck(name, hearer) {
  return `${name}: ${hearer} hears Claude Code's permission check, so hooks/register.ts must call registerPermissionCheck(addHook) after registerMod.`;
}
function createSessionsClient({ name, claude, report, hearChanges, hookOn, routeOn, permissionRoutes, pace }) {
  const call = async (method, input) => await claude.cmod.call({ to: cmodPluginName, method, input });
  const listening = new Map;
  const deciding = new Map;
  const queued = new Set;
  const parents = new Map;
  const readingParents = new Map;
  const known = new Map;
  let current = { id: noSession, title: "", project: "", cwd: "", model: "", harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: "", lastAt: "", isRunning: true };
  let told = { session: noSession };
  let described;
  const ownOnly = (method) => new Error(`${name}: ${method} works only in a mod's own session.`);
  const colored = ({ color: _color, ...data }) => told.session === data.id && told.color !== undefined ? { ...data, color: told.color } : data;
  const describedAs = (data, { session: _session, ...metadata }) => ({ ...data, ...metadata });
  const withMetadata = (data) => described?.session === data.id ? describedAs(data, described) : data;
  const relist = (told) => {
    const listed = known.get(told.session);
    if (listed !== undefined)
      known.set(told.session, describedAs(listed, told));
  };
  const redescribe = (next) => {
    described = next;
    current = withMetadata(current);
    relist(next);
  };
  const keyOf = (scope) => scope.session ?? current.id;
  const tellings = new Set;
  const subscribe = (key) => {
    if (queued.has(key))
      return;
    queued.add(key);
    const telling = Promise.resolve().then(async () => {
      queued.delete(key);
      const heard = (from) => [...from.get(key) ?? []].map(({ event, matcher, options, scope }) => ({ event, matcher: matcher === undefined ? undefined : sentMatcher(matcher), scope, ...options.onFailure === "refuse" ? { onFailure: "refuse" } : {}, ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs } }));
      const tracksTasks = [...listening.get(key) ?? [], ...deciding.get(key) ?? []].some(({ scope }) => scope.task !== undefined || scope.isEveryAgent === true);
      const subscriptions = [...heard(listening), ...tracksTasks ? [{ event: SubagentStart }] : []];
      await call(conversationMethods.subscribe, { session: key, subscriptions }).catch((error) => report(`sessions:${key}`, `Hears nothing from session ${key}`, error));
      await call(conversationMethods.watchBefore, { session: key, subscriptions: heard(deciding) }).catch((error) => report(`before:${key}`, `Changes nothing in session ${key}`, error));
      if (tracksTasks)
        await Promise.resolve(parentsOf(SessionId.parse(key))).catch((error) => report(`tasks:${key}`, "Could not read the tasks it listens under", error));
    });
    tellings.add(telling);
    telling.finally(() => tellings.delete(telling));
  };
  const subscribed = async () => {
    while (tellings.size > 0)
      await Promise.all(tellings);
  };
  const parentsOf = (session) => {
    const known = parents.get(session);
    if (known !== undefined)
      return known;
    const reading = readingParents.get(session);
    if (reading !== undefined)
      return reading;
    const read = whileCmodInstalls(() => call(conversationMethods.tasks, { session, all: true }), claude.clock.after, callDeadline.ms).then((tasks) => {
      const tree = new Map(tasks.map((task) => [task.id, task.parent]));
      parents.set(session, tree);
      return tree;
    }).finally(() => readingParents.delete(session));
    readingParents.set(session, read);
    return read;
  };
  const isUnderIn = (tree) => (task, ancestor) => {
    for (let at = task, steps = 0;at !== undefined && steps < 64; at = tree?.get(at), steps += 1)
      if (at === ancestor)
        return true;
    return false;
  };
  const inScope = ({ scope }, session, change) => {
    if (scope.task === undefined || scope.isAgent === true)
      return isInScope(scope, session, change, isUnderIn(undefined));
    const tree = parentsOf(session);
    if (tree instanceof Map)
      return isInScope(scope, session, change, isUnderIn(tree));
    return tree.then((read) => isInScope(scope, session, change, isUnderIn(read)), (error) => {
      report(`tasks:${session}`, "Could not read the tasks it listens under", error);
      return false;
    });
  };
  const remember = (session, change) => {
    if (change.type !== SubagentStart)
      return;
    parents.get(session)?.set(change.task.id, change.task.parent);
    readingParents.get(session)?.then((tree) => tree.set(change.task.id, change.task.parent), (error) => claude.ui.warn("tasks:read", `${name}: the tasks of ${session} stay unread until the next change: ${messageOf(error)}`));
  };
  const add = (into, scope, event, method, args, onChange) => {
    const key = keyOf(scope);
    const entry = { scope, event, method, ...listenerOf(name, method, args) };
    const set = into.get(key) ?? new Set;
    set.add(entry);
    into.set(key, set);
    onChange(key);
    return {
      remove() {
        for (const [at, held] of into) {
          if (!held.delete(entry))
            continue;
          if (held.size === 0)
            into.delete(at);
          onChange(at);
          return;
        }
      }
    };
  };
  const refusalOf = (options, takes, error) => options.onFailure === "refuse" && takes.includes("refuse") ? { refuse: `${name}: ${messageOf(error)}` } : undefined;
  const invoke = (method, options, cancel, run, takes = []) => withinTime(claude.clock, method, options, cancel, (time) => heldFor(claude.ui, name, method, () => run(time))).catch((error) => {
    if (cancel.aborted || error instanceof PassedTimeout && !method.startsWith("before"))
      return;
    report(`session:${method}`, `The ${method} listener failed`, error);
    return refusalOf(options, takes, error);
  });
  const decidersOf = (session, event) => [...deciding.get(session) ?? []].filter((entry) => entry.event === event);
  const decides = async (entry, session, change) => (entry.matcher === undefined || matches(payloadOf(change), entry.matcher)) && await inScope(entry, session, change);
  const combined = async (session, event, change, cancel) => {
    const askers = decidersOf(session, event).map((entry) => async (latest) => {
      if (!await decides(entry, session, latest))
        return;
      const payload = await payloadFor(session, latest);
      return invoke(entry.method, entry.options, cancel, async (time) => takenAnswer(entry.method, beforeAnswerKeys[event], await entry.listener(payload, time)), beforeAnswerKeys[event]);
    });
    const answer = await foldBefore(event, change, askers, (error) => report(`session:${methodOf("before", event)}`, `The ${methodOf("before", event)} listener failed`, error));
    return answer?.note === undefined ? answer : { ...answer, note: modNote(name, answer.note) };
  };
  const eventMethods = (scopeOf, hasBefore, ended) => {
    const method = (into, named, event) => (...args) => {
      if (ended !== undefined)
        throw new Error(`${name}: ${ended} has ended, so its ${named} never fires. Listen on its Session.`);
      const scope = scopeOf();
      if (routeOn === undefined || keyOf(scope) !== current.id)
        throw ownOnly(named);
      return add(into, scope, event, named, args, subscribe);
    };
    return Object.fromEntries([
      ...Object.entries(sessionEvents).filter(([named]) => named !== "Offer" && named !== "Send").map(([named, event]) => [`on${named}`, method(listening, `on${named}`, event)]),
      ...hasBefore ? beforeEvents.map((named) => [`before${named}`, method(deciding, `before${named}`, sessionEvents[named])]) : []
    ]);
  };
  let folders;
  const withFiles = async (message) => {
    if (message.type !== ToolCall && message.type !== ToolResult)
      return message;
    folders ??= Promise.all([claude.env.home(), claude.env.configHome()]).then(([home, configRoot]) => ({ home, configRoot }));
    return { ...message, files: await callFiles(name, claude, folders, { tool: message.name, input: message.input }, message.cwd) };
  };
  const messagesFrom = async (method, input) => Promise.all((await call(method, input)).map(withFiles));
  const searched = (request, matcher) => ({
    async* [Symbol.asyncIterator]() {
      let before = request["before"];
      for (;; ) {
        const page = await messagesFrom(conversationMethods.search, { ...request, ...before === undefined ? {} : { before } });
        for (const message of page)
          if (matcher === undefined || matches(message, matcher))
            yield message;
        const last = page.at(-1);
        if (last === undefined || page.length < searchLimit)
          return;
        before = { session: last.session, id: last.id };
      }
    }
  });
  const recordPart = (scope, ended) => ({
    search: (text, matcher) => searched({ text, ...scope }, matcher),
    ...eventMethods(() => scope, true, ended)
  });
  const turnOf = (scope, data) => {
    const task = data.prompt.task ?? scope.task;
    return {
      ...data,
      ...recordPart({ ...scope, ...task === undefined ? {} : { task }, turn: data.prompt.id }, data.closedAt === undefined ? undefined : `turn ${data.prompt.id}`),
      messages: () => messagesFrom(conversationMethods.messages, { session: scope.session, turn: data.prompt.id, ...task === undefined ? {} : { task } }),
      stop: async () => {
        if (data.closedAt !== undefined)
          throw new Error(`${name}: turn ${data.prompt.id} has ended, so there is nothing to stop.`);
        const session = scope.session ?? current.id;
        await act(session, "abort", { turn: data.prompt.id }, task === undefined ? undefined : { session, task });
      }
    };
  };
  const contextOf = (scope, data) => {
    const owned = { ...scope.session === undefined ? {} : { session: scope.session }, ...data.task === undefined ? {} : { task: data.task } };
    return {
      ...data,
      ...recordPart({ ...owned, context: data.number }, data.closedAt === undefined ? undefined : `context ${data.number}`),
      turns: async () => (await call(conversationMethods.turns, { ...owned, context: data.number })).map((turn) => turnOf(owned, turn))
    };
  };
  const subagentOf = (session, data) => {
    const record = data.isBackground === true ? { session: ownedSession(data) } : { session, task: data.id };
    return {
      id: data.id,
      title: data.title,
      openedBy: data.openedBy,
      openedAt: data.openedAt,
      ...data.closedAt === undefined ? {} : { closedAt: data.closedAt },
      ...data.status === undefined ? {} : { status: data.status },
      ...data.name === undefined ? {} : { name: data.name },
      ...data.spawnedBy === undefined ? {} : { spawnedBy: data.spawnedBy },
      ...data.isBackground === true ? { isBackground: true } : {},
      owner: ownerOf(session, data),
      ...recordPart({ session, task: data.id }),
      search: (text, matcher) => searched({ text, ...record }, matcher),
      subagents: async () => (await call(conversationMethods.tasks, record)).map((task) => subagentOf(record.session, task)),
      messages: () => messagesFrom(conversationMethods.messages, record)
    };
  };
  const payloadFor = async (session, change) => {
    const scope = { session };
    if (change.type === Message)
      return withFiles(change.message);
    if ("turn" in change)
      return turnOf(scope, change.turn);
    if ("context" in change)
      return contextOf(scope, change.context);
    if ("task" in change)
      return subagentOf(session, change.task);
    if ("usage" in change)
      return change.usage;
    if ("mail" in change)
      return change.mail;
    if ("offer" in change)
      return change.offer;
    return change.goal;
  };
  const act = (session, action, input, owned) => call(conversationMethods.act, { session: owned?.session ?? session, action, input, ...owned === undefined ? {} : { task: owned.task } });
  const sendHere = async ({ type, text, as }) => {
    if (type === Note) {
      if (as !== undefined)
        throw new Error(`${name}: a Note is always from this mod, so it takes no as.`);
      const added = await claude.session.append({ message: { type: "user", content: [{ type: "text", text: modNote(name, text) }] } });
      if (added.deny !== undefined)
        throw new Error(`${name}: Claude Code refused the note: ${added.deny}`);
      return;
    }
    const submitted = await claude.prompt.submit({ text, ...as === Person ? { asUser: true } : {} });
    if ("drop" in submitted && typeof submitted.drop === "string")
      throw new Error(`${name}: Claude Code dropped the prompt: ${submitted.drop}`);
  };
  const surfacesHere = async () => [...await claude.session.surfaces()];
  const isPast = (sequence, last) => Sequence.epochOf(sequence) !== Sequence.epochOf(last) || Sequence.countOf(sequence) > Sequence.countOf(last);
  const subscribeTo = (session, after, stop) => ({
    async* [Symbol.asyncIterator]() {
      if (hearChanges === undefined)
        throw new Error(`${name}: subscribe needs a connection to cmod serve, which this code lacks.`);
      const heard = [];
      let wake;
      stop?.addEventListener("abort", () => wake?.(), { once: true });
      const subscribed = (since) => call(conversationMethods.subscribeSession, { session, ...since === undefined ? {} : { after: since } });
      const first = await subscribed(after);
      const listening = hearChanges(session, first.provider, (change) => {
        heard.push(change);
        wake?.();
      });
      try {
        await listening.ready;
        const caught = await subscribed(first.sequence);
        let last = first.sequence;
        for (const answer of [first, caught]) {
          if (answer.snapshot !== undefined) {
            const snapshot = answer.snapshot;
            yield { kind: "snapshot", sequence: answer.sequence, session: sessionOf(() => snapshot, undefined, false, false) };
            last = answer.sequence;
          } else
            for (const { sequence, part } of answer.changes) {
              if (!isPast(sequence, last) && answer === caught)
                continue;
              yield { kind: "change", sequence, part };
              last = sequence;
            }
        }
        for (;; ) {
          if (stop?.aborted === true)
            return;
          const next = heard.shift();
          if (next === undefined) {
            await new Promise((resolve) => wake = resolve);
            wake = undefined;
            continue;
          }
          if (!isPast(next.sequence, last))
            continue;
          last = next.sequence;
          yield { kind: "change", sequence: next.sequence, part: next.part };
        }
      } finally {
        listening.remove();
      }
    }
  });
  const sessionOf = (read, owned, isOwner = owned !== undefined, hears = true) => {
    const id = () => read().id;
    const isHere = () => owned === undefined && id() === current.id;
    const scope = () => owned === undefined ? { session: id(), isAgent: true } : { session: owned.session, task: owned.task, isAgent: true };
    const where = () => owned === undefined ? { session: id() } : { session: owned.session, task: owned.task };
    const turnsOf = async (options = {}) => (await call(conversationMethods.turns, { ...where(), ...options })).map((turn) => turnOf(where(), turn));
    const contextsOf = async () => (await call(conversationMethods.contexts, where())).map((context) => contextOf(where(), context));
    const field = (get) => ({ get, enumerable: true, configurable: true });
    const data = Object.defineProperties({}, {
      ...Object.fromEntries(Object.keys(sessionFields).map((key) => [key, field(() => read()[key])])),
      native: field(() => nativeOf(read().harness, read().id)),
      process: field(() => processOf(read())),
      releasePolicy: field(() => read().release ?? defaultReleasePolicy),
      roles: field(() => read().roles ?? [])
    });
    Object.defineProperty(data, sessionMark, { value: true });
    const session = Object.assign(data, {
      search: (text, matcher) => recordPart(scope()).search(text, matcher),
      settings: (system) => read().roleSettings?.[system] ?? {},
      ...hears ? eventMethods(scope, true) : {},
      context: async () => {
        const all = await contextsOf();
        const last = all.at(-1);
        if (last === undefined)
          throw new Error(`${name}: session ${id()} has no context yet.`);
        return last;
      },
      contexts: contextsOf,
      turn: async () => {
        const [last] = await turnsOf({ last: 1 });
        return last?.closedAt === undefined ? last : undefined;
      },
      turns: turnsOf,
      messages: (options = {}) => messagesFrom(conversationMethods.messages, { ...where(), ...options }),
      subagents: async () => (await call(conversationMethods.tasks, where())).map((each) => subagentOf(id(), each)),
      subagent: async (subagentId) => {
        const found = (await call(conversationMethods.tasks, where())).find((each) => each.id === subagentId);
        return found === undefined ? undefined : subagentOf(id(), found);
      },
      update: async (changes) => {
        try {
          updateOf(changes);
          if (changes.metadata !== undefined)
            withMetadataEntry(read().metadata, name, changes.metadata);
        } catch (error) {
          throw new Error(`${name}: ${messageOf(error)}`);
        }
        const told = await act(id(), "update", changes, owned);
        if (changes.pinned !== undefined || changes.resting !== undefined)
          listed(await call(conversationMethods.session, { session: id() }));
        if (told === null)
          return;
        if (told.session === current.id)
          redescribe(told);
        else
          relist(told);
      },
      usage: async () => isHere() ? usageOf(claude) : act(id(), "usage", null, owned),
      surfaces: async () => isHere() ? surfacesHere() : act(id(), "surfaces", null, owned),
      commands: async () => isHere() ? commandsOf(claude) : act(id(), "commands", null, owned),
      async send(message) {
        if (message.text.trim() === "")
          throw new Error(`${name}: send needs text.`);
        if (message.as === Session && isHere())
          throw new Error(`${name}: session ${id()} cannot send as itself to itself.`);
        if (message.as === Session && current.id === "")
          throw new Error(`${name}: as: Session sends from the session the code runs in, and a cmod run script runs in none.`);
        if (message.task !== undefined && isHere())
          throw new Error(`${name}: send takes task only for a message to another session, and ${id()} is this one.`);
        if (isHere()) {
          await sendHere(message);
          return { state: "delivered" };
        }
        return await act(id(), "send", message, owned) ?? { state: "delivered" };
      },
      mail: async (options = {}) => call(conversationMethods.mail, { session: id(), ...options }),
      async end(request = {}) {
        await act(id(), "end", request.message === undefined ? null : { message: request.message }, owned);
      },
      async wait({ condition = ["ended"], heldMs = 0, timeoutMs } = {}) {
        const goal = condition.join(" or ");
        const fixed = (data) => sessionOf(() => data, undefined, false, false);
        const stop = new AbortController;
        const timers = [];
        let status = "unread";
        let reached;
        let matched;
        let held;
        const finish = (result) => {
          reached ??= result;
          stop.abort();
        };
        if (timeoutMs !== undefined)
          timers.push(claude.clock.after(timeoutMs, () => finish(new Error(`${name}: session ${id()} did not reach ${goal} within ${timeoutMs} ms, and its status is ${status}.`))));
        try {
          for await (const event of subscribeTo(id(), undefined, stop.signal)) {
            const read = event.kind === "snapshot" ? event.session : fixed(await call(conversationMethods.session, { session: id() }));
            if (stop.signal.aborted)
              break;
            status = read.isRunning ? read.process?.status ?? "starting" : "ended";
            if (!condition.includes(status)) {
              held?.cancel();
              held = undefined;
              if (status === "ended")
                finish(new Error(`${name}: session ${id()} ended before it reached ${goal}.`));
              continue;
            }
            matched = read;
            if (held !== undefined)
              continue;
            if (heldMs === 0)
              finish(read);
            else
              timers.push(held = claude.clock.after(heldMs, () => finish(matched ?? read)));
          }
        } finally {
          for (const timer of timers)
            timer.cancel();
        }
        if (reached instanceof Error)
          throw reached;
        if (reached === undefined)
          throw new Error(`${name}: waiting on session ${id()} ended with no answer.`);
        return reached;
      },
      open: () => act(id(), "open", null, owned),
      subscribe: (options = {}) => subscribeTo(id(), options.after),
      async release() {
        await act(id(), "release", null, owned);
      },
      async move(options) {
        await act(id(), "move", { to: { id: options.to.id, name: options.to.name } }, owned);
      },
      async visit(at) {
        await act(id(), "visit", at ?? new Date().toISOString(), owned);
      }
    });
    if (isOwner)
      return session;
    return Object.assign(session, {
      delete: async () => {
        await act(id(), "delete", null);
      },
      compact: async (options = {}) => {
        const isTurning = await session.turn() !== undefined;
        await act(id(), "compact", options);
        return { runs: isTurning ? "afterTurn" : "now" };
      },
      reload: () => act(id(), "reload", null),
      restart: () => act(id(), "restart", null),
      callTool: async (toolCall) => await withFiles(await act(id(), "callTool", toolCall))
    });
  };
  const ownerOf = (session, data) => {
    const parent = session === current.id ? current : known.get(session);
    const isBackground = data.isBackground === true;
    return sessionOf(() => {
      return {
        id: ownedSession(data),
        title: data.title,
        project: parent?.project ?? "",
        ...data.agentType === undefined ? {} : { agentType: data.agentType },
        model: data.model ?? "",
        harness: claudeCodeHarness,
        ...isBackground ? { parent: session } : {},
        isHeadless: isBackground ? known.get(data.id)?.isHeadless ?? false : parent?.isHeadless ?? false,
        metadata: (isBackground ? known.get(data.id)?.metadata : undefined) ?? {},
        cwd: parent?.cwd ?? "",
        isRunning: data.closedAt === undefined && (isBackground || (parent?.isRunning ?? true)),
        startedAt: data.openedAt,
        lastAt: data.closedAt ?? data.openedAt,
        ...data.forkedFrom === undefined ? {} : { forkedFrom: data.forkedFrom }
      };
    }, isBackground ? undefined : { session, task: data.id }, true);
  };
  const processListeners = new Map;
  const processHearers = (method, payload) => [...processListeners.get(method) ?? []].filter(({ matcher, isEveryAgent }) => (payload["task"] === undefined || isEveryAgent) && (matcher === undefined || matches(payload, matcher)));
  const raise = async (method, payload, cancel) => {
    const heard = processHearers(method, payload);
    if (!method.startsWith("before")) {
      await Promise.all(heard.map(({ listener, options }) => invoke(method, options, cancel, (time) => listener(payload, time))));
      return;
    }
    const takes = takesOf(method);
    const askers = heard.map(({ listener, options }) => () => invoke(method, options, cancel, async (time) => takenAnswer(method, takes, await listener(payload, time)), takes));
    return foldAnswers(method, takes, ["refuse"], undefined, askers, (error) => report(`session:${method}`, `The ${method} listener failed`, error));
  };
  const takesOf = (method) => answerKeys[method.slice("before".length)] ?? [];
  const refusalFor = (method, payload, error) => processHearers(method, payload).map((entry) => refusalOf(entry.options, takesOf(method), error)).find((answer) => answer !== undefined);
  const commandRun = async (e) => {
    const source = (await claude.command.list()).find((command) => command.name === e.command)?.source;
    return { session: current.id, cwd: current.cwd, name: e.command, args: e.args, ...defined({ source }), from: senderOf(e.origin, false) };
  };
  const commandListeners = { beforeRun: new Set, onRun: new Set };
  for (const [method, held] of Object.entries(commandListeners))
    processListeners.set(method, held);
  routeOn?.("command.run", async (e, next) => {
    if (commandListeners.beforeRun.size === 0 && commandListeners.onRun.size === 0)
      return next(e);
    const run = await commandRun(e);
    const answer = commandListeners.beforeRun.size === 0 ? undefined : await raise("beforeRun", run, next.signal);
    if (typeof answer?.["refuse"] === "string")
      return { text: answer["refuse"] };
    if (typeof answer?.["result"] === "string")
      return { text: answer["result"], ...typeof answer["exitCode"] === "number" ? { exitCode: answer["exitCode"] } : {} };
    const args = typeof answer?.["args"] === "string" ? answer["args"] : e.args;
    const ran = await next(args === e.args ? e : { ...e, args });
    raise("onRun", { ...run, args }, next.signal);
    return typeof answer?.["note"] === "string" ? { ...ran, context: [...ran.context ?? [], modNote(name, answer["note"])] } : ran;
  }, async (e, error) => {
    const refusal = commandListeners.beforeRun.size === 0 ? undefined : refusalFor("beforeRun", await commandRun(e), error);
    return refusal === undefined ? undefined : { text: refusal.refuse };
  });
  const listenTo = (method, named) => {
    if (hookOn === undefined || routeOn === undefined)
      throw ownOnly(method);
    const isBefore = method.startsWith("before");
    if (named === "PermissionCheck" || named === "PermissionRequest") {
      const routes = permissionRoutes?.();
      if (routes === undefined)
        throw new Error(withoutPermissionCheck(name, method));
      return routes(method, { name, raise, refusalFor, hookOn, routeOn, current: () => current });
    }
    const event = processEvents[named];
    const hook = (isBefore ? event.before : undefined) ?? event.on;
    if (method === "beforeSessionStart")
      routeOn("session.compact", trackCompaction);
    if (method === "beforeModelChange")
      hookOn(event.on, () => {
        const notes = modelNotes.splice(0);
        return notes.length === 0 ? undefined : { additionalContext: notes };
      });
    const failed = (input, error) => {
      const refusal = refusalFor(method, processPayloadOf(named, input), error);
      return refusal === undefined ? undefined : hookAnswerOf(name, named, refusal);
    };
    return hookOn(hook, async (input, signal) => {
      const payload = processPayloadOf(named, input);
      if (named === "SessionStart" && payload["source"] === "compact") {
        if (!isBefore)
          return;
        const task = compacting?.agentId;
        const model = task === undefined ? await claude.session.model() : undefined;
        const answer = await raise(method, { ...payload, ...defined({ task, model, title: current.title || undefined }) }, signal);
        if (answer === undefined)
          return;
        return hookAnswerOf(name, named, task === undefined ? answer : defined({ note: answer["note"] }));
      }
      if (!isBefore) {
        raise(method, payload, signal);
        return;
      }
      if (named === "ModelChange")
        modelNotes.splice(0);
      const answer = await raise(method, payload, signal);
      if (answer === undefined)
        return;
      if (named === "ModelChange" && typeof answer["note"] === "string" && answer["refuse"] === undefined)
        modelNotes.push(modNote(name, answer["note"]));
      return hookAnswerOf(name, named, answer);
    }, isBefore ? failed : undefined);
  };
  const modelNotes = [];
  let compacting;
  const trackCompaction = async (e, next) => {
    compacting = e;
    try {
      return await next(e);
    } finally {
      if (compacting === e)
        compacting = undefined;
    }
  };
  const listen = (method, args, isEveryAgent = false) => {
    const heard = listenerOf(name, method, args);
    const entry = { ...heard, options: method === "beforePermissionRequest" ? { ...heard.options, onFailure: "refuse" } : heard.options, isEveryAgent };
    const held = processListeners.get(method) ?? new Set;
    if (!processListeners.has(method)) {
      listenTo(method, method.replace(/^(on|before)/, ""));
      processListeners.set(method, held);
    }
    held.add(entry);
    return { remove: () => void held.delete(entry) };
  };
  const processMethods = () => Object.fromEntries(Object.entries(processEvents).flatMap(([named, event]) => [`on${named}`, ..."before" in event ? [`before${named}`] : []]).map((method) => [method, (...args) => listen(method, args)]));
  const here = sessionOf(() => current);
  const everyAgent = Object.assign({ search: (text, matcher) => recordPart({ session: current.id }).search(text, matcher) }, eventMethods(() => ({ session: current.id, isEveryAgent: true }), true), { beforeSessionStart: (...args) => listen("beforeSessionStart", args, true) });
  const currentSession = Object.assign(here, processMethods(), {
    agents: everyAgent,
    async scrollTo(message, options) {
      const { deny } = await claude.ui.scroll({ to: { requestId: message.id }, ...options?.block === undefined ? {} : { block: options.block } });
      if (deny !== undefined)
        throw new Error(`${name}: Claude Code did not scroll to the message: ${deny}`);
    },
    caption: (toolCall, text) => claude.ui.notice(toolCall.callId, text),
    async invalidateOffers(options = {}) {
      await call(conversationMethods.invalidateOffers, { breakPromptCache: options.breakPromptCache === true });
    },
    onActiveChange: (listener) => pace?.onActiveChange(listener, (error) => report("session:onActiveChange", "The onActiveChange listener failed", error)) ?? { remove: () => {
      return;
    } },
    onVisibleChange: (listener) => pace?.onVisibleChange(listener, (error) => report("session:onVisibleChange", "The onVisibleChange listener failed", error)) ?? { remove: () => {
      return;
    } },
    waitUntil(promise) {
      const id = globalThis.crypto.randomUUID();
      const hold = (isHeld) => call(conversationMethods.hold, { id, isHeld }).catch((error) => report(`session:hold`, isHeld ? "Cannot hold its session awake" : "Cannot let its session go", error));
      const holding = hold(true);
      const letGo = () => holding.then(() => hold(false));
      promise.then(letGo, letGo);
    }
  });
  Object.defineProperties(currentSession, { isActive: { get: () => pace?.isActive ?? true, enumerable: true }, isVisible: { get: () => pace?.isVisible ?? true, enumerable: true } });
  const failedBefore = (session, event, change, error) => {
    const asked = decidersOf(session, event).filter((entry) => isInScope(entry.scope, session, change, isUnderIn(parents.get(session))) && (entry.matcher === undefined || matches(payloadOf(change), entry.matcher)));
    return asked.map((entry) => refusalOf(entry.options, beforeAnswerKeys[event], error)).find((answer) => answer !== undefined);
  };
  const listed = (data) => {
    if (data.id !== current.id) {
      known.set(data.id, data);
      return sessionOf(() => known.get(data.id) ?? data, undefined, false, false);
    }
    current = { ...current, title: current.title || data.title, device: data.device, ...data.agent === undefined ? {} : { agent: data.agent }, ...data.parent === undefined ? {} : { parent: data.parent }, ...data.forkedFrom === undefined ? {} : { forkedFrom: data.forkedFrom }, ...data.effort === undefined ? {} : { effort: data.effort }, ...data.release === undefined ? {} : { release: data.release }, ...data.process === undefined ? {} : { process: data.process }, ...data.roles === undefined ? {} : { roles: data.roles }, ...data.roleSettings === undefined ? {} : { roleSettings: data.roleSettings } };
    return currentSession;
  };
  return {
    subscribed,
    sessions: {
      get current() {
        return currentSession;
      },
      list: async (options = {}) => (await call(conversationMethods.sessions, options)).map(listed),
      harnesses: () => call(conversationMethods.harnesses, {}),
      start: async (start) => listed(await call(conversationMethods.start, { ...startWireOf(start), ...start.metadata === undefined ? {} : { metadata: withMetadataEntry({}, name, start.metadata) } }).catch((error) => Promise.reject(new Error(`${name}: ${messageOf(error)}`)))),
      get: async (id) => listed(await call(conversationMethods.session, { session: id })),
      search: (text, matcher, options = {}) => searched({ text, ...searchOptionsOf(options) }, matcher)
    },
    changed(session, change, cancel) {
      remember(session, change);
      let payload;
      for (const entry of listening.get(session) ?? []) {
        const { event, method, matcher, listener, options } = entry;
        const deliver = () => {
          payload ??= payloadFor(session, change);
          payload.then((heard) => invoke(method, options, cancel, (time) => listener(heard, time))).catch((error) => report(`session:${method}`, `The ${method} listener failed`, error));
        };
        const isHeard = isHeardBy(event, matcher, change) && inScope(entry, session, change);
        if (isHeard === true)
          deliver();
        else if (isHeard !== false)
          isHeard.then((isIn) => isIn && deliver());
      }
    },
    answerBefore(session, event, change, cancel, process) {
      if (process !== undefined && session === current.id)
        current = { ...current, process };
      return combined(session, event, change, cancel);
    },
    failedBefore,
    raise,
    listen,
    turn: (data) => turnOf({ session: current.id }, data),
    follow(next) {
      const moved = next.id !== current.id && current.id !== "";
      const previous = current.id;
      current = withMetadata(colored({ device: current.device, ...moved || current.release === undefined ? {} : { release: current.release }, ...next, title: next.title || (next.id === current.id ? current.title : ""), isRunning: true, lastAt: new Date().toISOString() }));
      if (!moved)
        return;
      for (const into of [listening, deciding]) {
        const kept = into.get(previous);
        if (kept === undefined)
          continue;
        into.delete(previous);
        for (const entry of kept)
          if (entry.scope.session === previous)
            entry.scope = { ...entry.scope, session: current.id };
        into.set(current.id, new Set([...into.get(current.id) ?? [], ...kept]));
      }
      parents.delete(previous);
      subscribe(previous);
      subscribe(current.id);
    },
    recolor(next) {
      told = next;
      current = colored(current);
    },
    redescribe
  };
}
var recordOf = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
var defined = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
var placementOf = (input) => defined({ session: input["session_id"], task: input["agent_id"], agentType: input["agent_type"], cwd: input["cwd"], permissionMode: input["permission_mode"] });
var mcpServerOf = (server) => server === undefined ? undefined : { name: String(recordOf(server)["name"]), source: String(recordOf(server)["source"]) };
var modelChangeOf = (input) => ({
  model: input["to_model"],
  previous: input["from_model"],
  requested: input["requested_model"] ?? undefined,
  source: input["source"],
  contextTokenCount: input["context_tokens"],
  isCacheWarm: input["prompt_cache_warm"],
  cacheTtl: input["cache_ttl"],
  cacheWriteUsd: input["estimated_cache_write_usd"],
  pricing: input["pricing"]
});
var answerKeys = {
  Run: ["args", "note", "result", "exitCode", "refuse"],
  ProjectSetup: ["note"],
  SessionStart: ["note", "title", "reloadSkills", "firstPrompt"],
  ModelChange: ["ask", "refuse", "note"],
  WorktreeCreate: ["result"],
  Elicitation: ["refuse"],
  ElicitationResponse: ["refuse"],
  PermissionCheck: ["allow", "ask", "refuse", "note"],
  PermissionRequest: ["allow", "input", "updates", "refuse", "interrupt"],
  PermissionDenial: ["retry"],
  ToolBatch: ["note"],
  TodoCreate: ["refuse"],
  TodoComplete: ["refuse"],
  ReplyDisplay: ["text"]
};
var todoOf = (input) => ({ id: input["task_id"], subject: input["task_subject"], description: input["task_description"], teammate: input["teammate_name"] });
var processFields = {
  ProjectSetup: (input) => ({ trigger: input["trigger"] }),
  SessionStart: (input) => ({
    source: input["source"],
    model: input["model"],
    title: input["session_title"] || undefined,
    idleSeconds: input["seconds_since_last_response"],
    contextTokenCount: input["context_tokens"],
    isCacheWarm: input["prompt_cache_likely_expired"] === undefined ? undefined : input["prompt_cache_likely_expired"] !== true,
    cacheWriteUsd: input["estimated_cache_write_usd"]
  }),
  SessionEnd: (input) => ({ reason: input["reason"] === "prompt_input_exit" ? "exit" : input["reason"] }),
  ModelChange: modelChangeOf,
  CwdChange: (input) => ({ cwd: input["new_cwd"] ?? input["cwd"], previous: input["old_cwd"] }),
  DirectoryAdd: (input) => ({ directory: input["directory"], source: input["source"] === "slash_command" ? "command" : "sdk" }),
  WorktreeCreate: (input) => ({ name: input["name"] }),
  WorktreeRemove: (input) => ({ path: input["worktree_path"] }),
  Notification: (input) => ({ text: input["message"], title: input["title"], type: input["notification_type"] }),
  Elicitation: (input) => ({ id: input["elicitation_id"], server: input["mcp_server_name"], text: input["message"], mode: input["mode"], url: input["url"], schema: input["requested_schema"] }),
  ElicitationResponse: (input) => ({ id: input["elicitation_id"], server: input["mcp_server_name"], mode: input["mode"], action: input["action"], content: input["content"] }),
  PermissionRequest: (input) => ({ name: input["tool_name"], input: recordOf(input["tool_input"]), suggestions: input["permission_suggestions"] ?? [], mcpServer: mcpServerOf(input["mcp_server"]) }),
  PermissionDenial: (input) => ({ name: input["tool_name"], input: recordOf(input["tool_input"]), callId: input["tool_use_id"], reason: input["reason"], mcpServer: mcpServerOf(input["mcp_server"]) }),
  ToolBatch: (input) => ({
    calls: (Array.isArray(input["tool_calls"]) ? input["tool_calls"] : []).map((call) => {
      const fields = recordOf(call);
      return defined({ callId: fields["tool_use_id"], name: fields["tool_name"], input: recordOf(fields["tool_input"]), output: fields["tool_response"] });
    })
  }),
  TodoCreate: todoOf,
  TodoComplete: todoOf,
  ReplyDisplay: (input) => ({ replyId: input["message_id"], index: input["index"], isLast: input["final"], text: input["delta"] })
};
function startWireOf({ agent, ...start }) {
  if (agent === undefined)
    return start;
  return { ...start, agentType: agent.name, ..."definedBy" in agent ? {} : { definition: agent } };
}
function processPayloadOf(named, input) {
  const fields = recordOf(input);
  return { ...placementOf(fields), ...defined(processFields[named](fields)) };
}
function hookAnswerOf(name, named, answer) {
  const refuse = typeof answer["refuse"] === "string" ? answer["refuse"] : undefined;
  const note = typeof answer["note"] === "string" ? [modNote(name, answer["note"])] : undefined;
  if (named === "SessionStart")
    return defined({ additionalContext: note, sessionTitle: answer["title"], reloadSkills: answer["reloadSkills"] === true ? true : undefined, initialUserMessage: answer["firstPrompt"] });
  if (named === "ModelChange") {
    if (refuse !== undefined)
      return { permissionDecision: "deny", permissionDecisionReason: refuse };
    return typeof answer["ask"] === "string" ? { permissionDecision: "ask", permissionDecisionReason: answer["ask"] } : undefined;
  }
  if (named === "ProjectSetup")
    return defined({ additionalContext: note });
  if (named === "WorktreeCreate")
    return defined({ worktreePath: answer["result"] });
  if (named === "PermissionDenial")
    return answer["retry"] === true ? { retry: true } : undefined;
  if (named === "ToolBatch")
    return defined({ additionalContext: note });
  if (named === "ReplyDisplay")
    return defined({ displayContent: answer["text"] });
  return refuse === undefined ? undefined : { block: refuse };
}
function searchOptionsOf({ running, since, everyProject, metadata, before }) {
  return {
    ...running === undefined ? {} : { running },
    ...since === undefined ? {} : { since },
    ...everyProject === undefined ? {} : { everyProject },
    ...metadata === undefined ? {} : { metadata },
    ...before === undefined ? {} : { before: { session: before.session, id: before.id } }
  };
}

// node_modules/@cmodjs/core/runtime/router.js
var unaborted = new AbortController().signal;
function createRouter() {
  const routes = new Map;
  return {
    add(event, hook, failed) {
      const route = { hook, ...failed === undefined ? {} : { failed } };
      routes.set(event, [...routes.get(event) ?? [], route]);
      return {
        remove() {
          const chain = (routes.get(event) ?? []).filter((each) => each !== route);
          if (chain.length === 0)
            routes.delete(event);
          else
            routes.set(event, chain);
        }
      };
    },
    dispatch(event, e, next, signal = unaborted) {
      const chain = routes.get(event);
      const call = async (index, current) => {
        const route = chain?.[index];
        if (route === undefined)
          return next(current);
        return route.hook(current, Object.assign((passed) => call(index + 1, passed), { signal }));
      };
      return call(0, e);
    },
    dispatchFailure(event, e, error, next, called) {
      const chain = routes.get(event);
      const fail = async (index, current) => {
        const route = chain?.[index];
        if (route === undefined)
          return next(current);
        const answer = await route.failed?.(current, error, Object.assign((passed) => fail(index + 1, passed), { signal: unaborted, called }));
        return answer === undefined ? fail(index + 1, current) : answer;
      };
      return fail(0, e);
    }
  };
}

// node_modules/@cmodjs/core/runtime/rpc.js
var rpcCodes = {
  parse: -32700,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  closed: -32099,
  notHeld: -32098,
  notProvided: -32097,
  unreached: -32096,
  conflict: -32095,
  refused: -32094,
  cancelled: -32800
};

// node_modules/@cmodjs/core/references.js
var monthLength = 30 * 86400000;

// node_modules/@cmodjs/core/runtime/interfaces.js
var sessionsInterface = "cmod/Sessions";
var longHarnessCalls = new Set(["changePlugin", "link", "unlink", "test", "types"]);
var devicesInterface = "cmod/Devices";
var styleInterface = "cmod/Style";
var telemetryInterface = "cmod/Telemetry";
var agentsInterface = "cmod/Agents";
var programsInterface = "cmod/Programs";
var filesInterface = "cmod/Files";
var boardInterface = "cmod/Board";
var interfaceMethods = { providers: "cmod:providers", provider: "cmod:provider", provided: "cmod:provided", listen: "cmod:listenProvided", started: "cmod:startedProvided", unlisten: "cmod:unlistenProvided", tell: "cmod:tellProvided", ask: "cmod:askProvided", heard: "cmod:heard" };
var providerHoldMs = hookMs / 4;
function checkInterfaceName(name) {
  if (!interfaceName.test(name))
    throw new Error(`${name} is no interface name, such as demo/Platform.`);
}
function methodName(name, method) {
  return `${name}.${method}`;
}
var cancellableMark = Symbol("cancellable");
var forwardPath = "/programs/";
var unforwardedHeaders = new Set(["host", "content-length", "connection", "authorization"]);
function providerClient(name, identity, call, listen) {
  return new Proxy(identity, {
    get: (known, key) => {
      if (typeof key !== "string" || key === "then")
        return;
      if (key === "mod" || key === "program" || key === "session" || key === "device")
        return known[key];
      const event = /^(on|before)([A-Z]\w*)$/.exec(key);
      if (event === null)
        return (...args) => call(key, args);
      return (...args) => {
        const { matcher, listener, options } = listenerOf(name, key, args);
        return listen(event[1], event[2] ?? "", matcher, listener, options);
      };
    }
  });
}
var acceptMs = callDeadline.ms;
var sweepMs = longestMs / 10;
var deviceGone = [rpcCodes.unreached, rpcCodes.notProvided];
var loggedActions = ["reload", "restart"];
var pidActions = ["open", "send", ...loggedActions];
var isSessionReference = (value) => isObject(value) && value["$mid"] === "Session" && typeof value["id"] === "string";
function marshalled(value) {
  if (Array.isArray(value))
    return value.map(marshalled);
  if (typeof value !== "object" || value === null)
    return value;
  if (value[sessionMark] === true)
    return { $mid: "Session", id: value.id };
  if (Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, marshalled(item)]));
}
async function revived(value, sessionOf) {
  if (isSessionReference(value))
    return sessionOf(SessionId.parse(value.id));
  if (Array.isArray(value))
    return Promise.all(value.map((item) => revived(item, sessionOf)));
  if (!isObject(value))
    return value;
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([field, item]) => [field, await revived(item, sessionOf)])));
}
function passable(method, value, path) {
  if (typeof value === "function" || typeof value === "symbol")
    throw new Error(`${method} returned a value Claude Code cannot pass between plugins: ${path === "" ? "the answer" : path} is a ${typeof value}.`);
  if (Array.isArray(value))
    return value.map((item, index) => passable(method, item, `${path}[${index}]`));
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, passable(method, item, path === "" ? field : `${path}.${field}`)]));
}
function createProviders({ name, call, changed, after, report, held, sessionOf }) {
  const provided = new Map;
  const heard = new Map;
  let nextListener = 0;
  const toCmod = (method, input) => whileCmodInstalls(() => call(cmodPluginName, method, input), after, callDeadline.ms);
  const run = async ({ interface: named, method, args }) => {
    const runs = provided.get(named)?.[method];
    if (runs === undefined)
      throw new Error(`${name} provides no ${named}.${method}.`);
    const given = await revived(args, sessionOf);
    return passable(`${named}.${method}`, marshalled(await held(`its ${named} provider's ${method}`, () => runs(...given)) ?? null), "");
  };
  const replyingTo = new Map;
  const replying = async (replyTo, run) => {
    const cancel = new AbortController;
    replyingTo.set(replyTo, cancel);
    await new Promise((resolve) => after(0, resolve));
    const reply = await run(cancel.signal).then((value) => ({ replyTo, value }), (error) => ({ replyTo, error: messageOf(error) }));
    replyingTo.delete(replyTo);
    if (!cancel.signal.aborted)
      await toCmod(conversationMethods.reply, reply).catch(report);
  };
  const answer = (method, asked, caller, signal) => {
    const answering = (run) => {
      if (asked.replyTo === undefined || caller !== cmodPluginName)
        return run(signal);
      replying(asked.replyTo, run);
      return Promise.resolve({ isReplying: true });
    };
    if (method === interfaceMethods.heard && caller === cmodPluginName)
      return answering(async (within) => await held(`a listener of ${asked.id.split("#")[0] ?? ""}`, () => heard.get(asked.id)?.(asked.payload, within)) ?? null);
    return method === interfaceMethods.provided && asked.program === undefined ? answering(() => run(asked)) : undefined;
  };
  const listening = new Map;
  const client = (named, identity) => providerClient(named, identity, (method, args) => {
    const asked = { interface: named, method, args: marshalled(args), ...identity };
    return beforeDeadline({ after }, callDeadline, methodName(named, method), async () => {
      await Promise.all(listening.get(named) ?? []);
      return revived(await (identity.mod === name && identity.program === undefined ? run(asked) : call(identity.program === undefined ? identity.mod : cmodPluginName, interfaceMethods.provided, asked)), sessionOf);
    });
  }, (kind, event, matcher, listener, options) => {
    const id = `${named}#${nextListener += 1}`;
    heard.set(id, listener);
    const ready = toCmod(interfaceMethods.listen, { id, interface: named, kind, event, ...identity, ...matcher === undefined ? {} : { matcher: sentMatcher(matcher) }, ...options }).then(() => {
      return;
    }, (error) => {
      heard.delete(id);
      report(error);
    });
    const pending = listening.get(named) ?? new Set;
    pending.add(ready);
    listening.set(named, pending);
    ready.then(() => pending.delete(ready));
    return {
      ready,
      remove() {
        if (heard.delete(id))
          toCmod(interfaceMethods.unlisten, { id }).catch(report);
      }
    };
  });
  return {
    provided: () => [...provided.keys()],
    async started(error) {
      await Promise.allSettled([...listening.values()].flatMap((pending) => [...pending]));
      await toCmod(interfaceMethods.started, error === undefined ? {} : { error }).catch((failure) => {
        if (!isNoMethod(cmodPluginName, interfaceMethods.started, failure))
          report(failure);
      });
    },
    cancel: (replyTo) => replyingTo.get(replyTo)?.abort(new Error(`${name}: the cmod plugin cancelled this listener.`)),
    provide(named, methods) {
      checkInterfaceName(named);
      provided.set(named, methods);
      const ready = Promise.resolve(changed());
      const send = (method, event, payload, options) => toCmod(method, { interface: named, event, payload, ...options?.first === true ? { first: true } : {} });
      return {
        remove() {
          if (provided.get(named) === methods && provided.delete(named))
            changed();
        },
        tell: (event, payload) => void send(interfaceMethods.tell, event, payload).catch(report),
        ask: (event, payload, options) => send(interfaceMethods.ask, event, payload, options),
        ready
      };
    },
    async providers(named) {
      const listed = await toCmod(interfaceMethods.providers, { name: named });
      return [...listed.mods.map((mod) => client(named, { mod, device: listed.device })), ...listed.programs.map((identity) => client(named, identity))];
    },
    serveProvider: (named, at) => client(named, at ?? { mod: cmodPluginName, program: cmodPluginName }),
    answer
  };
}

// node_modules/@cmodjs/core/runtime/held.js
var heldLock = "Lock file is already being held";

// node_modules/@cmodjs/core/runtime/session-files.js
var writing = new Map;
function sessionFiles(claude, data) {
  const read = async (session) => {
    const text = await claude.fs.read(sessionStatePath(data, session)).catch(ifMissing(undefined));
    if (text === undefined)
      return;
    return JSON.parse(text);
  };
  const update = (session, change) => {
    const path = sessionStatePath(data, session);
    const turn = async () => {
      const before = await read(session);
      const after = change(before);
      if (after === undefined)
        return;
      const copy = `${path}.${globalThis.crypto.randomUUID()}.tmp`;
      await claude.fs.write(copy, JSON.stringify(after));
      await claude.fs.rename(copy, path);
    };
    const previous = writing.get(path) ?? Promise.resolve();
    const run = previous.then(turn, turn);
    writing.set(path, run);
    return run;
  };
  return {
    read,
    update,
    get: async (session, key) => (await read(session))?.values[key],
    set: (session, key, value) => update(session, (record) => ({ ...record, values: { ...record?.values, [key]: value } }))
  };
}

// node_modules/@cmodjs/core/runtime/state.js
var lifetimes = ["memory", "session", "project", "global"];
var keptProjects = 20;
var listeners = new WeakMap;
var writebackMs = 5000;
var unread = Symbol("unread");
function sessionKeyOf(name, key, session) {
  return `${name}.${key}.sessions.${session}`;
}
var reading;
function readsOf(run) {
  const outer = reading;
  const reads = new Set;
  reading = reads;
  try {
    return [run(), reads];
  } finally {
    reading = outer;
    for (const read of reads)
      outer?.add(read);
  }
}
function createState({ name, initial, session, root, claude, report, changed: redraw, forkParent, data, runningSessions }) {
  const changed = (key) => {
    redraw(key);
    for (const listener of listeners.get(state) ?? [])
      listener();
  };
  const files = sessionFiles(claude, data);
  const declared = declaredGroups(name, initial);
  const hasSession = Object.keys(declared.session).length > 0;
  const current = copied(declared);
  let projectRoot = root;
  let sessionId = session;
  let turn = Promise.resolve();
  const inTurn = (task) => {
    const run = turn.then(task);
    turn = Promise.allSettled([run]);
    return run;
  };
  const ownersKey = (key) => `${name}.${key}.projects.`;
  const storeKey = (lifetime, key, owner) => lifetime === "global" ? `${name}.${key}` : lifetime === "project" ? `${ownersKey(key)}${owner}` : sessionKeyOf(name, key, owner);
  const read = (lifetime, key, owner) => claude.store.get(storeKey(lifetime, key, owner));
  const write = async (lifetime, key, value, owner, seen) => {
    if (lifetime === "session")
      return files.set(owner, key, value);
    const stored = storeKey(lifetime, key, owner);
    const before = await claude.store.get(stored);
    if (seen.value !== unread && JSON.stringify(before) !== JSON.stringify(seen.value))
      return;
    seen.value = before;
    if (lifetime !== "project") {
      if (JSON.stringify(before) === JSON.stringify(value))
        return;
      return claude.store.set(stored, value);
    }
    await claude.store.delete(stored);
    await claude.store.set(stored, value);
    const owners = (await claude.store.keys()).filter((each) => each.startsWith(ownersKey(key)));
    for (const oldest of owners.slice(0, -keptProjects))
      await claude.store.delete(oldest);
  };
  const unwritten = new Map;
  let isWritebackDue = false;
  let isEnding = false;
  const writeBack = () => {
    isWritebackDue = false;
    for (const { lifetime, key, value, owner, seen } of unwritten.values())
      keep(lifetime, key, value, owner, seen);
  };
  const keep = (lifetime, key, value, owner, seenBefore) => {
    const stored = storeKey(lifetime, key, owner);
    const seen = { value: seenBefore };
    return inTurn(() => write(lifetime, key, value, owner, seen)).then(() => void unwritten.delete(stored), (error) => {
      const failed = (cause) => {
        unwritten.delete(stored);
        report({ id: `state:${lifetime}.${key}`, message: `Could not keep state.${lifetime}.${key}`, error: cause });
      };
      if (!messageOf(error).includes(heldLock))
        return failed(error);
      if (isEnding)
        return failed(new Error(`Another Claude Code held the store's lock until this session ended: ${messageOf(error)}`));
      unwritten.set(stored, { lifetime, key, value, owner, seen: unwritten.get(stored)?.seen ?? seen.value });
      if (isWritebackDue)
        return;
      isWritebackDue = true;
      claude.clock.after(writebackMs, writeBack);
    });
  };
  const transcriptsKey = `${name}.$transcripts.`;
  let recordedSession;
  let forgetting = Promise.resolve();
  const takeOld = async (owner, isMoved, stored) => {
    const suffix = `.sessions.${owner}`;
    const transcriptKey = `${transcriptsKey}${owner}`;
    const keys = (stored ?? await claude.store.keys()).filter((key) => key.startsWith(`${name}.`) && key.endsWith(suffix) || key === transcriptKey).sort((one, other) => Number(one === transcriptKey) - Number(other === transcriptKey));
    const values = {};
    let transcript;
    for (const key of keys) {
      const value = await claude.store.get(key);
      if (key.startsWith(transcriptsKey))
        transcript = value;
      else
        values[key.slice(name.length + 1, -suffix.length)] = value;
    }
    if (keys.length === 0)
      return;
    if (isMoved) {
      await files.update(owner, (record) => record === undefined ? { ...typeof transcript === "string" ? { transcript } : {}, values } : undefined);
      forgetting = forgetting.then(async () => {
        for (const key of keys)
          await claude.store.delete(key).catch(failed);
      });
    }
    return values;
  };
  const readSession = async (owner) => (await files.read(owner))?.values ?? takeOld(owner, true);
  const failed = (error) => report({ id: "state:move", message: "Could not move old values", error });
  const moveOldSessions = async (current) => {
    const stored = await claude.store.keys();
    const owners = stored.flatMap((key) => key.startsWith(transcriptsKey) && key !== `${transcriptsKey}${current}` ? [key.slice(transcriptsKey.length)] : []);
    if (owners.length === 0)
      return;
    const running = await runningSessions();
    for (const owner of owners.filter((each) => !running.includes(each)).slice(0, 5))
      await takeOld(owner, true, stored);
  };
  const loadGroups = async (only, next) => {
    const loaded = [];
    const saved = only.includes("session") && hasSession ? await readSession(next.session) ?? {} : {};
    for (const lifetime of only) {
      for (const key of Object.keys(declared[lifetime]))
        loaded.push([lifetime, key, lifetime === "memory" ? undefined : lifetime === "session" ? saved[key] : await read(lifetime, key, next.root)]);
    }
    projectRoot = next.root;
    sessionId = next.session;
    for (const [lifetime, key, saved] of loaded)
      current[lifetime][key] = saved === undefined ? declared[lifetime][key] : frozen(name, `${lifetime}.${key}`, saved);
    changed();
  };
  const copySession = async (from, to) => {
    if (!hasSession)
      return;
    const saved = (await files.read(from))?.values ?? await takeOld(from, false) ?? {};
    const values = Object.fromEntries(Object.entries(saved).filter(([key, value]) => value !== undefined && Object.hasOwn(declared.session, key)));
    if (Object.keys(values).length > 0)
      await files.update(to, (record) => record === undefined ? { values } : undefined);
  };
  const group = (lifetime) => new Proxy(current[lifetime], {
    get(target, key) {
      if (typeof key === "string")
        reading?.add(`${lifetime}.${key}`);
      return Reflect.get(target, key);
    },
    set(target, key, value) {
      if (typeof key !== "string")
        throw new Error(`${name}: mod.state.${lifetime} keys are text, not ${String(key)}.`);
      if (!Object.hasOwn(declared[lifetime], key))
        throw new Error(`${name}: mod.state.${lifetime}.${key} is not declared. Add it to state.${lifetime} in defineMod with its starting value.`);
      if (Object.is(target[key], value))
        return true;
      target[key] = frozen(name, `${lifetime}.${key}`, value);
      if (lifetime !== "memory") {
        const owner = lifetime === "project" ? projectRoot : sessionId;
        keep(lifetime, key, value, owner, unread);
      }
      changed(`${lifetime}.${key}`);
      return true;
    }
  });
  const state = Object.freeze(Object.fromEntries(Object.keys(initial).map((lifetime) => [lifetime, group(lifetime)])));
  return {
    state,
    get root() {
      return projectRoot;
    },
    changed,
    load: () => inTurn(async () => {
      if (hasSession && await readSession(sessionId) === undefined) {
        const parent = await forkParent();
        if (parent !== undefined)
          await copySession(parent, sessionId);
      }
      return loadGroups(lifetimes, { root: projectRoot, session: sessionId });
    }),
    moveTo: (nextRoot) => inTurn(async () => nextRoot === projectRoot ? undefined : loadGroups(["project"], { root: nextRoot, session: sessionId })),
    switchSession: (nextSession, source, transcript) => inTurn(async () => {
      if (nextSession !== sessionId && source === "fork")
        await copySession(sessionId, nextSession);
      if (hasSession && nextSession !== recordedSession) {
        if (nextSession !== sessionId)
          await readSession(nextSession);
        await files.update(nextSession, (record) => ({ transcript, values: record?.values ?? {} }));
        recordedSession = nextSession;
        moveOldSessions(nextSession).catch(failed);
      }
      if (nextSession === sessionId)
        return;
      return loadGroups(["memory", "session"], { root: projectRoot, session: nextSession });
    }),
    async end() {
      isEnding = true;
      await Promise.all([...unwritten.values()].map(({ lifetime, key, value, owner, seen }) => keep(lifetime, key, value, owner, seen)));
      isEnding = false;
    }
  };
}
function declaredGroups(name, initial) {
  const groups = { memory: {}, session: {}, project: {}, global: {} };
  for (const [lifetime, values] of Object.entries(initial)) {
    if (!isLifetime(lifetime))
      throw new Error(`${name}: state.${lifetime} is not a lifetime. Put each value in state.memory, state.session, state.project, or state.global.`);
    if (!isPlainObject(values))
      throw new Error(`${name}: state.${lifetime} is not an object of values. Write state: { ${lifetime}: { key: value } }.`);
    for (const [key, value] of Object.entries(values))
      groups[lifetime][key] = frozen(name, `${lifetime}.${key}`, value);
  }
  return groups;
}
function copied(groups) {
  return { memory: { ...groups.memory }, session: { ...groups.session }, project: { ...groups.project }, global: { ...groups.global } };
}
function isLifetime(group) {
  return lifetimes.includes(group);
}
function frozen(name, path, value) {
  const isArray = Array.isArray(value);
  if (!isArray && !isPlainObject(value))
    return value;
  const copy = isArray ? value.map((item) => frozen(name, path, item)) : Object.fromEntries(Object.entries(value).map(([field, item]) => [field, frozen(name, path, item)]));
  const example = isArray ? `mod.state.${path} = [...mod.state.${path}, item]` : `mod.state.${path} = { ...mod.state.${path}, field: value }`;
  const refuse = () => {
    throw new Error(`${name}: mod.state.${path} cannot change in place. Assign it a new value, such as ${example}, so the mod redraws and keeps it.`);
  };
  return new Proxy(Object.freeze(copy), { set: refuse, defineProperty: refuse, deleteProperty: refuse });
}
function isPlainObject(value) {
  if (typeof value !== "object" || value === null)
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// node_modules/@cmodjs/core/runtime/ui.js
var partMethods = {
  list: "cmod:parts",
  draw: "cmod:draw",
  press: "cmod:press",
  shown: "cmod:shown",
  changed: "cmod:partsChanged",
  stylers: "cmod:markdownStylers",
  readResource: "cmod:readResource"
};
var stalePress = "that button drew before the last redraw. Press the one it shows now.";
var drawnRows = ["prompt", "notice", "commandOutput"];
var unmeasuredColumns = 80;
function viewportColumns(e) {
  return e.viewport?.columns ?? unmeasuredColumns;
}
function styledAt(e, columns = viewportColumns(e)) {
  return { surface: e.surface, columns: Math.max(columns, 0) };
}
async function openLink(claude, href, surface) {
  if (surface === "terminal") {
    const [browser, sshConnection, display, waylandDisplay] = await Promise.all([claude.env.browser(), claude.env.sshConnection(), claude.env.display(), claude.env.waylandDisplay()]);
    const os = browser || sshConnection ? "" : (await claude.process.run(["uname", "-s"])).stdout.trim().toLowerCase();
    const command = browserCommand({ os, browser, sshConnection, display, waylandDisplay }, href);
    if (command !== undefined && (await claude.process.run(command)).exitCode === 0)
      return "opened";
  }
  const copied = await claude.ui.copy({ text: href, surface });
  if (!copied.isCopied)
    throw new Error(`cmod could not open ${href} or copy it: ${copied.reason}`);
  return "copied";
}
var bullet = "⏺";
function paneSize(pane, state) {
  const size = {};
  for (const key of sizeKeys) {
    const wanted = pane[key];
    const value = typeof wanted === "function" ? wanted(state) : wanted;
    if (value === undefined)
      continue;
    if (!Number.isInteger(value) || value <= 0)
      throw new Error(`the pane "${pane.id}" gets ${key} ${value} from its state. Return a whole number above 0, or undefined for Claude Code's default.`);
    size[key] = value;
  }
  return size;
}
function times2(count) {
  return count === 1 ? "1 time" : `${count} times`;
}
function pieceProps(props, given, isFirst) {
  const merged = { ...props, ...given };
  return isFirst || !("isFirstOfReply" in merged) ? merged : { ...merged, isFirstOfReply: false };
}
function laterKeys(key) {
  let used = 0;
  return () => key === undefined ? undefined : `${key}:${used += 1}`;
}
function inheriting(props, draw, laterKey = laterKeys(props.key)) {
  const { dimColor, onLinkPress, pressableLinks } = props;
  const inherited = { ...dimColor === undefined ? {} : { dimColor }, ...onLinkPress === undefined ? {} : { onLinkPress }, ...pressableLinks === undefined ? {} : { pressableLinks } };
  let isKeyTaken = false;
  const keyOf = (left) => {
    if (left.key !== undefined)
      return left.key;
    if (isKeyTaken)
      return laterKey();
    isKeyTaken = true;
    return props.key;
  };
  return (left) => {
    const key = keyOf(left);
    return draw({ ...inherited, ...key === undefined ? {} : { key }, ...left });
  };
}
function threw(error) {
  return `threw, so Claude Code draws its own: ${messageOf(error)}`;
}
async function drawComponent(table, draw, drawDefault, markdown, source) {
  const calls = [];
  let first;
  try {
    first = drawWith(table, () => draw(({ children, ...props }) => {
      const drawing = table.Box({});
      calls.push({ given: props, drawing });
      return drawing;
    }), markdown);
  } catch (error) {
    return { failure: threw(error) };
  }
  if (calls.length === 0)
    return { drawing: first, isClaudesRow: false };
  const [only] = calls;
  if (source !== undefined && calls.length === 1 && only?.drawing === first && Object.entries(only.given).every(([key, value]) => key === "source" && value === source))
    return;
  const whole = calls.findIndex((call) => call.drawing === first);
  const pieces = await Promise.all(calls.map(({ given }, index) => drawDefault(given, index === whole)));
  let used = 0;
  let second;
  try {
    second = drawWith(table, () => draw(() => pieces[used++] ?? Box({})), markdown);
  } catch (error) {
    return { failure: threw(error) };
  }
  if (used !== pieces.length)
    return { failure: `used Default ${times2(pieces.length)}, then ${times2(used)}, so Claude Code draws its own. A render must draw the same for the same props.` };
  return { drawing: second, isClaudesRow: whole >= 0 };
}
function drawPieces(pieces, place) {
  const spaced = pieces.map(({ drawing, isClaudesRow }, index) => (index > 0 || place === "inReply") && !isClaudesRow ? Box({ marginTop: 1, flexDirection: "column", children: drawing }) : drawing);
  const column = (drawings) => Box({ flexDirection: "column", children: drawings });
  const [opening, ...rest] = spaced;
  if (place !== "opensReply" || opening === undefined)
    return column(spaced);
  if (pieces[0]?.isClaudesRow !== true)
    return Box({ children: [Box({ minWidth: 2, children: Text({ color: "text", children: bullet }) }), Box({ flexDirection: "column", flexGrow: 1, children: spaced })] });
  return column([opening, Box({ paddingLeft: 2, children: column(rest) })]);
}
function merged(updates) {
  const parts = updates.findLast((update) => update.parts !== undefined)?.parts;
  const requests = updates.flatMap((update) => update.requests ?? []);
  const isRedrawn = updates.some((update) => update.redraw === true);
  const changed = [...new Set(updates.flatMap((update) => update.changed ?? []))];
  const resources = [...new Set(updates.flatMap((update) => update.resources ?? []))];
  const isStart = updates.some((update) => update.isStart === true);
  const isPaced = isRedrawn && updates.every((update) => update.redraw !== true || update.isPaced === true);
  return { ...parts === undefined ? {} : { parts }, ...isRedrawn ? { redraw: true } : {}, ...isPaced ? { isPaced: true } : {}, ...changed.length === 0 ? {} : { changed }, ...resources.length === 0 ? {} : { resources }, ...requests.length === 0 ? {} : { requests }, ...isStart ? { isStart } : {} };
}
var keptDrawInputs = 200;
var tellGapMs = 100;
function createUi({ name, claude, router, report, announce, mod, borrowed, nextDraw, provided, drawnIn, rest }) {
  const panes = new Map;
  const paneLogs = new Map;
  const openPanes = new Set;
  const paneStates = new Map;
  const syncPanes = async () => {
    const listed = new Map((await claude.ui.panes()).map((open) => [open.id, open]));
    for (const id of panes.keys()) {
      const open = listed.get(id);
      if (open?.isPlaced === true)
        openPanes.add(id);
      else
        openPanes.delete(id);
      if (open === undefined)
        paneStates.delete(id);
      else
        paneStates.set(id, { isShown: open.isShown, isFocused: open.isFocused });
    }
  };
  const readPanes = () => syncPanes().catch((error) => claude.ui.warn("panes:read", `${name} keeps its panes' open, shown, and focused state from before: ${messageOf(error)}`));
  const requestedSizes = new Map;
  const styles = new Set;
  const styleReads = new Set;
  const paneReads = new Set;
  const markdownRenders = new Map;
  const rowRenders = new Map;
  const heldReplies = new Map;
  let read;
  let stylers = [];
  let stylersSeen = 0;
  let isRouted = false;
  let isResizeQueued = false;
  const widgets = new Map;
  const parts = new Map;
  let shownParts = { open: [], shown: null, isFocused: false };
  const draws = new Map;
  const latestDraws = new Map;
  const failedDraws = new Set;
  let beforeStart = [];
  let askedDepth = 0;
  const askedCalls = new Set;
  let unheldRequests = 0;
  let collected;
  let collecting = 0;
  let pressing = 0;
  let handOff;
  let pressLeft;
  let queued;
  let isCooling = false;
  let queuedWaiters = [];
  const partList = () => {
    const provides = [...provided(), ...markdownRenders.size > 0 ? [styleInterface] : []];
    const rows = [...new Set([...rowRenders.keys(), ...heldReplies.size > 0 ? ["commandOutput"] : []])];
    return {
      widgets: [...widgets.values()].map(({ id, title, areas: listed, place }) => ({ id, title, areas: listed, ...place === undefined ? {} : { place } })),
      pages: [...parts.values()].map(({ init, place }) => ({ id: init.id, title: init.title, ...place === undefined ? {} : { place }, ...init.app === undefined ? {} : { app: { uri: init.app, fallback: init.fallback } } })),
      ...provides.length === 0 ? {} : { provides },
      ...rows.length === 0 ? {} : { rows }
    };
  };
  const hear = (listed, isRestyled) => {
    if (!Array.isArray(listed))
      return;
    const heard = listed.filter((styler) => typeof styler === "string" && styler !== name);
    if (!isRestyled && heard.join("\x00") === stylers.join("\x00"))
      return;
    stylers = heard;
    stylersSeen += 1;
    if (name === cmodPluginName || panes.size > 0)
      claude.ui.invalidate("ui.render");
  };
  const treeOf = (render, handlers) => {
    const drawn = render();
    return drawn === undefined ? null : elementData(drawn, (run) => handlers.push(run) - 1);
  };
  const isDrawingChanged = (key, inputs) => {
    const unchanged = [];
    for (const sent of inputs.values()) {
      const handlers = [];
      try {
        if (JSON.stringify(treeOf(sent.render, handlers)) !== sent.tree)
          return true;
      } catch (error) {
        claude.ui.warn(`drawing:${key}`, `${name}: the ${key} drawing threw, so the cmod plugin asks for it again: ${messageOf(error)}`);
        return true;
      }
      unchanged.push([sent, handlers]);
    }
    for (const [sent, handlers] of unchanged) {
      const latest = sent.draws.at(-1);
      if (latest !== undefined && draws.has(latest))
        draws.set(latest, { id: key, handlers });
    }
    return false;
  };
  const changedParts = () => [...latestDraws].filter(([key, inputs]) => key !== "markdown" && !key.startsWith("row:") && isDrawingChanged(key, inputs)).map(([key]) => key.slice(key.indexOf(":") + 1));
  const withChangedParts = ({ redraw, ...update }) => {
    if (redraw !== true)
      return update;
    const changed = changedParts();
    return changed.length === 0 ? update : { ...update, redraw, changed };
  };
  const tell = async (needed, isAsked) => {
    if (Object.keys(needed).length === 0)
      return;
    const input = { ...needed, ...isAsked ? { isAsked: true } : {} };
    return claude.cmod.call({ to: cmodPluginName, method: partMethods.changed, input }).then((answer) => {
      if (isAsked && input.requests !== undefined && !(isObject(answer) && answer["isHeld"] === true))
        unheldRequests += 1;
      if (isObject(answer) && name !== cmodPluginName)
        hear(answer["stylers"], false);
    }, (error) => {
      if (isStillInstalling(cmodPluginName, error))
        return;
      claude.ui.warn("parts:tell", `${name}: the cmod plugin did not hear about its widgets, views, and pages: ${messageOf(error)}`);
    });
  };
  const tellQueued = async () => {
    const needed = withChangedParts(merged(queued ?? []));
    const waiting = queuedWaiters;
    queued = undefined;
    queuedWaiters = [];
    if (needed.changed !== undefined) {
      isCooling = true;
      claude.clock.after(tellGapMs, () => {
        isCooling = false;
        if (queued !== undefined)
          tellQueued();
      });
    }
    try {
      await tell(needed, false);
    } finally {
      for (const resolve of waiting)
        resolve();
    }
  };
  let startWaiters = [];
  const send = (update) => {
    if (collected !== undefined)
      return void collected.push(update);
    if (beforeStart !== undefined)
      return void beforeStart.push(update);
    if (askedDepth === 0) {
      const told = new Promise((resolve) => queuedWaiters.push(resolve));
      if (queued !== undefined)
        queued.push(update);
      else {
        queued = [update];
        if (!isCooling)
          Promise.resolve().then(tellQueued);
      }
      return told;
    }
    const told = tell(withChangedParts(update), true).finally(() => askedCalls.delete(told));
    askedCalls.add(told);
    return told;
  };
  const asked = async (run) => {
    askedDepth += 1;
    try {
      const value = await run();
      while (askedCalls.size > 0)
        await Promise.allSettled(askedCalls);
      return value;
    } finally {
      askedDepth -= 1;
    }
  };
  const collect = async (run) => {
    collecting += 1;
    collected ??= [];
    const handedOff = new Promise((resolve) => handOff = resolve);
    try {
      await Promise.race([run(), handedOff]);
    } finally {
      collecting -= 1;
      handOff = undefined;
    }
    const mine = collected;
    collected = collecting === 0 ? undefined : [];
    return withChangedParts(merged(mine));
  };
  const logOnce = (what) => {
    let hasLogged = false;
    return (failure) => {
      if (!hasLogged)
        report({ id: `draw:${what}`, message: `The ${what} failed`, description: failure });
      hasLogged = true;
    };
  };
  const renderOf = (type) => markdownRenders.get(type);
  const drawnBlock = (piece, at, drawClaudes, keyPrefix, nestedIn) => {
    if ("text" in piece)
      return drawClaudes({ text: piece.text });
    const { render, props: block } = piece;
    const draw = () => drawKeyed(keyPrefix, () => render.Component({ ...block, ...at, Default: ({ source = block.source }) => drawClaudes({ text: source }) }));
    try {
      return nestedIn === undefined ? draw() : drawWith(nestedIn.table, draw, nestedIn.markdown);
    } catch (error) {
      render.log(threw(error));
      return drawClaudes({ text: block.source });
    }
  };
  const othersFrom = (table, at, from, unkeyedScope) => (props, laterKey = laterKeys(props.key)) => {
    if (from >= stylers.length)
      return table.Markdown(props);
    const scope = props.key ?? unkeyedScope();
    for (const [index, styler] of stylers.entries()) {
      if (index < from)
        continue;
      const cached = `${stylersSeen}\x00${at.surface}\x00${at.columns}\x00${props.text}`;
      const next = othersFrom(table, at, index + 1, unkeyedScope);
      const drawn = drawWith(table, () => borrowed(styler, cached, { markdown: props.text, ...at }, scope), inheriting(props, (part) => next(part, laterKey), laterKey));
      if (drawn !== undefined)
        return drawn;
    }
    return table.Markdown(props);
  };
  const markdownIn = (table, at) => {
    const reader = read;
    let unkeyed = 0;
    const unkeyedScope = () => String(unkeyed++);
    const others = othersFrom(table, at, 0, unkeyedScope);
    if (reader === undefined)
      return stylers.length === 0 ? undefined : others;
    const styled = (props) => {
      const pieces = reader(props.text, renderOf);
      if (pieces.every((piece) => ("text" in piece)))
        return others(props);
      const scope = props.key ?? unkeyedScope();
      const laterKey = laterKeys(props.key);
      const drawClaudes = inheriting(props, (part) => others(part, laterKey), laterKey);
      const drawings = pieces.map((piece, index) => drawnBlock(piece, at, drawClaudes, `${scope}:${index}:`, { table, markdown: inheriting(props, styled, laterKey) }));
      return drawPieces(drawings.map((drawing) => ({ drawing, isClaudesRow: false })), "pane");
    };
    return styled;
  };
  const markdownDrawing = (text, at) => {
    const pieces = read === undefined ? [] : read(text, renderOf);
    if (pieces.every((piece) => ("text" in piece)))
      return Markdown({ text });
    return drawnAs(at.surface === "terminal" ? drawnIn() : plainTerminal, () => drawPieces(pieces.map((piece, index) => ({ drawing: drawnBlock(piece, at, Markdown, `${index}:`), isClaudesRow: false })), "pane"));
  };
  const routeMarkdown = (createReader) => {
    if (read !== undefined)
      return;
    const reader = createReader();
    read = reader;
    router.add("ui.render", async (e, next) => {
      if (e.component !== "AssistantMessage")
        return next(e);
      const pieces = reader(e.props.text, renderOf, e.requestId);
      if (pieces.every((piece) => ("text" in piece)))
        return next(e);
      const table = claude.ui.resolve(e);
      const nested = markdownIn(table, styledAt(e));
      const drawClaudes = (text, isFirst) => next({ ...e, props: pieceProps(e.props, { text }, isFirst) });
      const drawn = await Promise.all(pieces.map(async (piece, index) => {
        if ("text" in piece)
          return;
        const { render, props: block } = piece;
        const component = await drawComponent(table, (Default) => drawKeyed(`${index}:`, () => render.Component({ ...block, ...styledAt(e), id: e.requestId, Default })), ({ source = block.source }, isClaudesRow) => drawClaudes(source, index === 0 && isClaudesRow), nested, block.source);
        if (component === undefined)
          return;
        if (!("failure" in component))
          return component;
        render.log(component.failure);
        return;
      }));
      const runs = [];
      const placed = [];
      pieces.forEach((piece, index) => {
        const own = drawn[index];
        if (own !== undefined)
          return void placed.push(own);
        const last = runs.at(-1);
        if (last !== undefined && placed.at(-1) === last)
          return void (last.end = piece.end);
        const run = { start: piece.start, end: piece.end, isFirst: index === 0 };
        runs.push(run);
        placed.push(run);
      });
      const claudes = await Promise.all(runs.map((run) => drawClaudes(e.props.text.slice(run.start, run.end), run.isFirst)));
      const ordered = placed.map((each) => ("drawing" in each) ? each : { drawing: claudes[runs.indexOf(each)], isClaudesRow: true });
      return drawWith(table, () => drawPieces(ordered, e.props.isFirstOfReply ? "opensReply" : "inReply"));
    });
  };
  const openAt = (pane, size, focus) => {
    requestedSizes.set(pane.id, size);
    const { id, title, closeOnEscape, holdToasts } = pane;
    return claude.ui.open({ id, title, ...size, ...closeOnEscape === true ? { closeOnEscape } : {}, ...holdToasts === true ? { holdToasts } : {}, ...focus === true ? { focus } : {} });
  };
  const resize = async (pane) => {
    try {
      const size = paneSize(pane, mod().state);
      const requested = requestedSizes.get(pane.id);
      if (requested?.columns === size.columns && requested?.rows === size.rows)
        return;
      await openAt(pane, size);
    } catch (error) {
      claude.ui.warn(`pane:resize:${pane.id}`, `${name}: the ${pane.title} pane kept its size: ${messageOf(error)}`);
    }
  };
  const handle = async (pane, handler, run) => {
    try {
      await run();
    } catch (error) {
      report({ id: `pane:${pane.id}:${handler}`, message: `The ${pane.title} pane's ${handler} threw`, error });
    }
  };
  const routePanes = () => {
    if (isRouted)
      return;
    isRouted = true;
    router.add("ui.render", (e, next) => {
      const added = panes.get(e.requestId);
      if (added === undefined || e.component !== "Pane")
        return next(e);
      const { init } = added;
      openPanes.add(init.id);
      paneStates.set(init.id, { isShown: true, isFocused: e.props.isFocused });
      readPanes();
      const table = claude.ui.resolve(e);
      try {
        const [drawn, reads] = readsOf(() => drawWith(table, () => init.render(mod(), { ...e.props, surface: e.surface, params: added.params }), markdownIn(table, styledAt(e, e.props.bodyColumns))));
        for (const read of reads)
          paneReads.add(read);
        return drawn;
      } catch (error) {
        paneLogs.get(init.id)?.(`threw: ${messageOf(error)}`);
        return drawWith(table, () => Text({ color: "error", children: `The ${init.title} pane could not draw: ${messageOf(error)}` }));
      }
    });
    router.add("ui.scroll", async (e, next) => {
      const init = panes.get(e.requestId)?.init;
      const moved = await next(e);
      if (init?.onScroll === undefined || e.component !== "Pane" || moved.deny !== undefined)
        return moved;
      await handle(init, "onScroll", () => init.onScroll?.(mod(), e));
      return moved;
    });
    router.add("ui.close", async (e, next) => {
      openPanes.delete(e.id);
      paneStates.delete(e.id);
      const closed = await next(e);
      await readPanes();
      const init = panes.get(e.id)?.init;
      if (init?.onClose !== undefined)
        await handle(init, "onClose", () => init.onClose?.(mod(), e));
      return closed;
    });
  };
  const scrollIn = (id, target, options) => claude.ui.scroll({ to: target, in: id, ...options?.block === undefined ? {} : { block: options.block } }).then(({ deny }) => {
    if (deny !== undefined)
      throw new Error(`${name}: Claude Code did not scroll ${id}: ${deny}`);
  });
  const addPane = (init) => {
    checkPane(name, init, panes.has(init.id) ? "pane" : undefined);
    const added = { init, params: undefined };
    panes.set(init.id, added);
    paneLogs.set(init.id, logOnce(`${init.title} pane`));
    announce(`the ${init.title} pane`);
    routePanes();
    const sized = init;
    const pane = {
      id: init.id,
      get isOpen() {
        return openPanes.has(init.id);
      },
      get isShown() {
        return paneStates.get(init.id)?.isShown ?? false;
      },
      get isFocused() {
        return paneStates.get(init.id)?.isFocused ?? false;
      },
      get params() {
        return added.params;
      },
      async open(...[options]) {
        if (options !== undefined && "params" in options)
          added.params = options.params;
        const { isPlaced } = await openAt(sized, paneSize(sized, mod().state), options?.focus);
        if (isPlaced)
          openPanes.add(init.id);
        await syncPanes();
        claude.ui.invalidate("ui.render");
      },
      async close() {
        await claude.ui.close({ id: init.id });
        openPanes.delete(init.id);
        paneStates.delete(init.id);
        await syncPanes();
      },
      toggle: (options) => openPanes.has(init.id) ? pane.close() : pane.open(options),
      scrollTo: (target, options) => scrollIn(init.id, target, options),
      async focus(key) {
        const { deny } = await claude.ui.focus({ requestId: init.id, key });
        if (deny !== undefined)
          throw new Error(`${name}: Claude Code did not focus "${key}" in the ${init.title} pane: ${deny}`);
      },
      remove() {
        if (panes.get(init.id) !== added)
          return;
        panes.delete(init.id);
        paneLogs.delete(init.id);
        if (openPanes.has(init.id))
          claude.ui.close({ id: init.id }).catch((error) => claude.ui.warn(`pane:close:${init.id}`, `${name}: the ${init.title} pane stayed open: ${messageOf(error)}`));
        openPanes.delete(init.id);
        paneStates.delete(init.id);
      }
    };
    return pane;
  };
  const openEntry = (id) => shownParts.open.find((each) => each.id === id);
  const takenBy = (id) => widgets.has(id) ? "widget" : parts.get(id)?.kind;
  const addPart = (kind, init, place) => {
    checkPart(name, kind, init.id, init.title, takenBy(init.id));
    const added = { init, kind, place, params: undefined };
    const key = `${kind}:${init.id}`;
    let requested;
    parts.set(init.id, added);
    announce(place === "settings" ? `the ${init.title} view in Settings` : `the ${init.title} ${kind}`);
    send({ parts: partList() });
    const part = {
      id: init.id,
      get isOpen() {
        if (requested?.[0] === shownParts)
          return requested[1];
        return place === "settings" ? shownParts.shown === init.id : openEntry(init.id) !== undefined;
      },
      get isShown() {
        return [shownParts.shown, ...shownParts.inApps ?? []].includes(init.id);
      },
      get isFocused() {
        return shownParts.shown === init.id && shownParts.isFocused;
      },
      get params() {
        return openEntry(init.id)?.params ?? added.params;
      },
      async open(...[options]) {
        if (options !== undefined && "params" in options)
          added.params = options.params;
        requested = [shownParts, true];
        await send({ requests: [{ open: init.id, ...added.params === undefined ? {} : { params: added.params }, ...options?.focus === true ? { focus: true } : {} }] });
      },
      toggle: (options) => part.isOpen ? part.close() : part.open(options),
      close: async () => {
        requested = [shownParts, false];
        await send({ requests: [{ close: init.id }] });
      },
      scrollTo: async (target, options) => {
        await send({ requests: [{ scroll: init.id, to: target, ...options?.block === undefined ? {} : { block: options.block } }] });
      },
      focus: async (focused) => {
        const latest = [...latestDraws.get(key)?.values() ?? []].at(-1);
        if (latest === undefined || !drawsFocusable(treeOf(latest.render, []), focused))
          throw new Error(`${name}: the ${init.title} ${kind} draws no Button, Input, or Select with the key "${focused}".`);
        await send({ requests: [{ focus: init.id, key: focused }] });
      },
      remove() {
        if (parts.get(init.id) !== added)
          return;
        parts.delete(init.id);
        forgetDraws(key);
        send({ parts: partList(), requests: [{ close: init.id }] });
      }
    };
    return part;
  };
  const resources = new Map;
  const addResource = (init) => {
    if (!init.uri.startsWith(`ui://${name}/`))
      throw new Error(`mod.resources.add takes a ui://${name}/ uri of this mod, got ${init.uri}.`);
    if (resources.has(init.uri))
      throw new Error(`${name}: the resource ${init.uri} is already added. Add each uri once.`);
    resources.set(init.uri, init);
    return {
      changed() {
        if (resources.get(init.uri) === init)
          send({ resources: [init.uri] });
      },
      dispose() {
        if (resources.get(init.uri) === init)
          resources.delete(init.uri);
      }
    };
  };
  const addWidget = (init) => {
    checkPart(name, "widget", init.id, init.title, takenBy(init.id));
    widgets.set(init.id, init);
    announce(`the ${init.title} widget`);
    send({ parts: partList() });
    return {
      id: init.id,
      remove() {
        if (widgets.get(init.id) !== init)
          return;
        widgets.delete(init.id);
        forgetDraws(`widget:${init.id}`);
        send({ parts: partList() });
      }
    };
  };
  const addStyle = ({ kind, render }) => {
    const markdown = typeof kind === "string" ? undefined : kind;
    const component = componentOf(kind);
    if (markdown === undefined && component === undefined)
      throw new Error(`${name}: ${String(kind)} is not a kind styles.add draws, such as ToolCall or CodeBlock.`);
    const feature = `the style of ${nameOf(kind)}`;
    if (styles.has(feature))
      throw new Error(`${name}: ${feature} is already added. Add one style per kind.`);
    styles.add(feature);
    announce(feature);
    const Component = (props) => {
      const [drawn, reads] = readsOf(() => render(mod(), props));
      for (const read of reads)
        styleReads.add(read);
      return drawn;
    };
    const stop = (subscription) => () => {
      subscription?.remove();
      if (markdown !== undefined && markdownRenders.delete(markdown.markdown))
        send({ parts: partList() });
      if (typeof kind === "string" && drawnRows.includes(kind) && rowRenders.delete(kind))
        send({ parts: partList() });
      styles.delete(feature);
      claude.ui.invalidate("ui.render");
    };
    if (markdown !== undefined) {
      markdownRenders.set(markdown.markdown, { Component, log: logOnce(`${nameOf(kind)} style`) });
      routeMarkdown(markdown.createReader);
      send({ parts: partList() });
      return { kind, remove: stop() };
    }
    const log = logOnce(`${nameOf(kind)} style`);
    if (typeof kind === "string" && drawnRows.includes(kind)) {
      rowRenders.set(kind, Component);
      send({ parts: partList() });
    }
    const drawing = router.add("ui.render", async (e, next) => {
      if (e.component !== component)
        return next(e);
      const table = claude.ui.resolve(e);
      const drawn = await drawComponent(table, (Default) => Component({ ...e.props, ...styledAt(e), id: e.requestId, Default }), (given, isClaudesRow) => next({ ...e, props: pieceProps(e.props, given, isClaudesRow) }), markdownIn(table, styledAt(e)));
      if (drawn === undefined)
        return next(e);
      if ("failure" in drawn) {
        log(drawn.failure);
        return next(e);
      }
      if (e.component !== "AssistantMessage")
        return drawn.drawing;
      return drawWith(table, () => drawPieces([drawn], e.props.isFirstOfReply ? "opensReply" : "inReply"));
    });
    return { kind, remove: stop(drawing) };
  };
  const forgetDraws = (key) => {
    for (const kept of latestDraws.get(key)?.values() ?? [])
      for (const draw of kept.draws)
        draws.delete(draw);
    latestDraws.delete(key);
  };
  const drawPart = (key, title, input, render, drawFailure = () => {
    return;
  }) => {
    let handlers = [];
    let tree;
    try {
      tree = treeOf(render, handlers);
      failedDraws.delete(key);
    } catch (error) {
      if (!failedDraws.has(key))
        report({ id: key, message: `The ${title} could not draw`, error });
      failedDraws.add(key);
      handlers = [];
      tree = treeOf(() => drawFailure(error), handlers);
    }
    const number = nextDraw();
    const inputs = latestDraws.get(key) ?? new Map;
    latestDraws.set(key, inputs);
    const drawnFor = JSON.stringify("turn" in input ? { ...input, turn: input.turn.prompt.id } : input);
    const earlier = inputs.get(drawnFor)?.draws ?? [];
    const kept = [...earlier, number].slice(-2);
    for (const draw of earlier)
      if (!kept.includes(draw))
        draws.delete(draw);
    inputs.delete(drawnFor);
    inputs.set(drawnFor, { draws: kept, tree: JSON.stringify(tree), render });
    const [oldest] = inputs;
    if (inputs.size > keptDrawInputs && oldest !== undefined) {
      for (const draw of oldest[1].draws)
        draws.delete(draw);
      inputs.delete(oldest[0]);
    }
    draws.set(number, { id: key, handlers });
    return { draw: number, tree };
  };
  const rowDrawing = async ({ row, props, surface, columns }) => {
    if (row === "commandOutput" && typeof props["text"] === "string") {
      for (const held of heldReplies.keys()) {
        const data = await held(props["text"]);
        if (data !== undefined)
          return () => elementOf(data, `${name}/command:`, () => {
            return;
          });
      }
    }
    const Component = rowRenders.get(row);
    return Component === undefined ? undefined : () => Component({ ...props, surface, columns, id: "", Default: () => {
      return;
    } });
  };
  const drawRow = async (input) => {
    const render = await rowDrawing(input);
    return render === undefined ? null : drawPart(`row:${input.row}`, `${input.row} style`, input, render);
  };
  const refuseApp = () => {
    throw new Error("An app shows only its own mod's ui:// resources.");
  };
  const appDraws = new Map;
  const drawnApp = (app, key) => {
    const number = appDraws.get(key) ?? nextDraw();
    appDraws.set(key, number);
    return { draw: number, app };
  };
  const draw = (input) => {
    if ("markdown" in input)
      return drawPart("markdown", "markdown style", input, () => markdownDrawing(input.markdown, { surface: input.surface, columns: input.columns }));
    if ("page" in input) {
      const { page, ...props } = input;
      const added = parts.get(page);
      if (added === undefined)
        throw new Error(`${name} has no view or page ${page}.`);
      const title = `${added.init.title} ${added.kind}`;
      const { init } = added;
      if (init.app !== undefined && resourceHost(init.app) === name)
        return drawnApp({ uri: init.app, fallback: init.fallback }, `${added.kind}:${page}`);
      const render = init.app === undefined ? () => init.render(mod(), props) : refuseApp;
      return drawPart(`${added.kind}:${page}`, title, input, render, (error) => Text({ color: "error", children: `The ${title} could not draw: ${messageOf(error)}` }));
    }
    const { widget: id, turn, ...given } = input;
    const widget = widgets.get(id);
    if (widget === undefined || !widget.areas.includes(given.area))
      return null;
    const context = given.area === TurnEnd && turn !== undefined ? { ...given, turn } : given;
    return drawPart(`widget:${id}`, `${widget.title} widget`, input, () => widget.render(mod(), context));
  };
  const press = async ({ draw: drawn, handler, args }, caller) => {
    const known = draws.get(drawn);
    const run = known?.handlers[handler];
    if (known === undefined || run === undefined)
      throw new Error(`${name}: ${stalePress}`);
    if (caller !== cmodPluginName && known.id !== "markdown")
      throw new Error(`${name}: ${caller} pressed a button only the cmod plugin draws.`);
    const pressed = async () => {
      pressing += 1;
      try {
        await run(...args);
      } catch (error) {
        report({ id: known.id, message: "Its button failed", error, isCritical: true });
      } finally {
        pressing -= 1;
      }
    };
    if (caller === cmodPluginName)
      return collect(pressed);
    await pressed();
    return null;
  };
  return {
    panes: { add: addPane },
    views: { add: (init) => addPart("view", init, "sidebar") },
    pages: { add: (init) => addPart("page", init) },
    resources: { add: addResource },
    settings: {
      add: (init) => addPart("view", init, "settings"),
      open: async () => {
        await send({ requests: [{ settings: true }] });
      }
    },
    widgets: { add: addWidget },
    styles: { add: addStyle },
    asked,
    async leavePress() {
      if (handOff !== undefined) {
        const release = handOff;
        handOff = undefined;
        pressLeft = new Promise((resolve) => claude.clock.after(0, () => resolve(pressLeft = undefined)));
        release();
      }
      await pressLeft;
    },
    isPersonActing: () => askedDepth > 0 || collecting > 0 || pressing > 0,
    async answerInput(run, passInput) {
      const before = unheldRequests;
      const answer = await asked(run);
      if (unheldRequests > before)
        await passInput();
      return answer;
    },
    answer(method, input, caller) {
      const isMarkdown = method === partMethods.draw && isObject(input) && typeof input["markdown"] === "string";
      if (caller !== cmodPluginName && !isMarkdown && method !== partMethods.press)
        return;
      if (method === partMethods.list)
        return Promise.resolve({ value: partList() });
      if (method === partMethods.draw) {
        const asked = input;
        if ("row" in asked)
          return drawRow(asked).then((value) => ({ value }));
        const drawn = "widget" in asked ? `the ${asked.widget} widget` : ("page" in asked) ? `the ${asked.page} page` : "a markdown style";
        return Promise.resolve().then(() => ({ value: heldFor(claude.ui, name, `drawing ${drawn}`, () => draw(asked)) }));
      }
      if (method === partMethods.press)
        return press(input, caller).then((value) => ({ value }));
      if (method === partMethods.shown) {
        shownParts = input;
        return Promise.resolve({ value: null });
      }
      if (method === partMethods.readResource) {
        const uri = isObject(input) ? input["uri"] : undefined;
        const resource = typeof uri === "string" ? resources.get(uri) : undefined;
        if (typeof uri !== "string" || resource === undefined)
          return Promise.reject(new Error(`${name} has no resource ${String(uri)}.`));
        return Promise.resolve().then(() => resource.read(uri)).then((value) => ({ value }));
      }
      if (method === partMethods.stylers) {
        hear(input, true);
        return Promise.resolve({ value: null });
      }
      return;
    },
    markdownIn,
    markdownDrawing,
    rowDrawing,
    keepReplies(held, isAnyKept) {
      heldReplies.set(held, isAnyKept);
      send({ parts: partList() });
    },
    restyled: (stylers) => hear(stylers, true),
    drawsOnScreen: async () => name === cmodPluginName || styles.size > 0 || panes.size > 0 || (await Promise.all([...heldReplies.values()].map((isAnyKept) => isAnyKept()))).includes(true),
    told: async () => {
      if (queued === undefined)
        return;
      isCooling = false;
      await tellQueued();
    },
    relisted() {
      const isStarting = beforeStart !== undefined;
      const told = send({ parts: partList() });
      return isStarting ? new Promise((resolve) => startWaiters.push(resolve)) : told ?? Promise.resolve();
    },
    started() {
      const held = merged(beforeStart ?? []);
      beforeStart = undefined;
      const waiting = startWaiters;
      startWaiters = [];
      Promise.resolve(send({ ...held, parts: partList(), isStart: true })).finally(() => {
        for (const resolve of waiting)
          resolve();
      });
    },
    changed(key) {
      if (widgets.size > 0 || parts.size > 0)
        rest.hold("parts:redraw", (wasHeld) => void send({ redraw: true, ...wasHeld ? { isPaced: true } : {} }));
      const isDrawnFrom = key === undefined ? openPanes.size > 0 || styles.size > 0 : openPanes.size > 0 && paneReads.has(key) || styles.size > 0 && styleReads.has(key);
      if (isDrawnFrom)
        claude.ui.invalidate("ui.render");
      if (openPanes.size === 0 || isResizeQueued)
        return;
      isResizeQueued = true;
      Promise.resolve().then(() => {
        isResizeQueued = false;
        for (const { init } of panes.values()) {
          if (openPanes.has(init.id))
            resize(init);
        }
      });
    },
    async restorePanes() {
      if (panes.size > 0)
        await syncPanes();
    }
  };
}

// node_modules/@cmodjs/core/runtime/installer.js
var installView = "cmod:install";
var keptDraws = 8;
function createInstaller(name, claude, waiting, nextDraw) {
  let question;
  let isOpen = false;
  let isSeen = false;
  let waitingForShow = [];
  let collected;
  const draws = new Map;
  const send = async (update) => {
    if (collected !== undefined)
      return void collected.push(update);
    await withBareRefusals(claude()).cmod.call({ to: cmodPluginName, method: partMethods.changed, input: update });
  };
  const log = (what) => (error) => claude().ui.warn("installer:page", `${name}: ${what}: ${messageOf(error)}`);
  const open = (isAsked) => send({ requests: [{ open: installView, focus: true }], ...isAsked ? { isAsked: true } : {} });
  const show = async (next, build, cancelled) => {
    question?.cancel();
    const answer = new Promise((resolve) => {
      let isAnswered = false;
      const done = (value) => {
        if (isAnswered)
          return;
        isAnswered = true;
        waiting.hide();
        claude().clock.after(0, () => resolve(value));
      };
      question = { ...build(done), cancel: () => done(cancelled) };
    });
    waiting.show(() => open(true), next);
    if (isOpen) {
      await send({ redraw: true, changed: [installView] }).catch(log("the installer did not redraw"));
    } else {
      isOpen = true;
      await open(false).catch((error) => {
        isOpen = false;
        waiting.hide();
        throw error;
      });
    }
    for (const resolve of waitingForShow)
      resolve();
    waitingForShow = [];
    return answer;
  };
  const redraw = () => void send({ redraw: true, changed: [installView] }).catch(log("the installer did not redraw"));
  const actions = (...buttons) => Box({ gap: 2, flexShrink: 0, children: buttons });
  const dialog = (title, ...children) => Box({ flexDirection: "column", gap: 1, children: [title, ...children] });
  const draw = (props) => {
    if (question === undefined && !isOpen)
      claude().clock.after(0, () => void send({ requests: [{ close: installView }] }).catch(log("a leftover install view stayed open")));
    const handlers = [];
    const tree = elementData(question?.draw(props) ?? Text({ dimColor: true, children: `${name} needs nothing from you now.` }), (run) => handlers.push(run) - 1);
    const drawn = nextDraw();
    draws.set(drawn, handlers);
    for (const kept of draws.keys())
      if (draws.size > keptDraws)
        draws.delete(kept);
    return { draw: drawn, tree };
  };
  const collect = async (run) => {
    const outer = collected;
    const mine = [];
    collected = mine;
    try {
      await run();
    } finally {
      collected = outer;
    }
    return merged(mine);
  };
  const press = async ({ draw: drawn, handler, args }) => {
    const run = draws.get(drawn)?.[handler];
    if (run === undefined)
      throw new Error(`${name}: ${stalePress}`);
    return collect(() => run(...args));
  };
  return {
    answer(method, input) {
      const { page, ...props } = isObject(input) ? input : {};
      if (method === partMethods.draw && page === installView)
        return Promise.resolve({ value: draw({ ...props, params: undefined }) });
      if (method === partMethods.press && isObject(input) && typeof input["draw"] === "number" && draws.has(input["draw"]))
        return press(input).then((value) => ({ value }));
      return;
    },
    hear(shown) {
      if (shown.open.some((each) => each.id === installView)) {
        isSeen = isOpen;
        return;
      }
      if (!isSeen)
        return;
      isOpen = false;
      isSeen = false;
      question?.cancel();
    },
    options(missing, save) {
      const saved = new Map;
      const failures = new Map;
      return show(`Enter ${missing.length === 1 ? "one setting" : `${missing.length} settings`}`, (answer) => ({
        draw: () => dialog(Text({ bold: true, children: `Set up ${name}` }), Text({ children: `${name} needs ${missing.length === 1 ? "one setting" : `${missing.length} settings`}:` }), ...missing.map(([key, option]) => {
          const label = Box({ flexDirection: "column", children: [Text({ bold: true, children: option.title }), ...option.description === "" ? [] : [Text({ dimColor: true, wrap: "wrap", children: option.description })]] });
          if (option.type === "secret") {
            return Box({ flexDirection: "column", children: [label, Text({ dimColor: true, wrap: "wrap", children: `${secretFix} Then press Next.` }), filledButton({ key: `secret:${key}`, label: "Open /config", onPress: () => void claude().command.run({ command: "config" }) })] });
          }
          const failure = failures.get(key);
          const field = Input({
            key: `option:${key}`,
            label: "Value",
            placeholder: option.type === "choice" ? (option.choices ?? []).join(", ") : option.type === "toggle" ? "true or false" : option.type === "list" ? "comma-separated" : "",
            value: saved.get(key) ?? "",
            submitLabel: "save",
            onSubmit: (value) => void save(key, value).then((refused) => {
              if (refused === undefined) {
                saved.set(key, value);
                failures.delete(key);
              } else
                failures.set(key, refused);
            }).catch((error) => failures.set(key, messageOf(error))).finally(redraw)
          });
          const status = failure !== undefined ? [Text({ color: "error", wrap: "wrap", children: failure })] : saved.has(key) ? [Text({ color: "success", children: "✓ saved" })] : [];
          return Box({ flexDirection: "column", children: [label, field, ...status] });
        }), actions(filledButton({ key: "next", hotkey: "x", variant: "primary", label: "Next", onPress: () => answer(true) }), filledButton({ key: "not-now", hotkey: "n", label: "Not now", onPress: () => answer(false) })))
      }), false);
    },
    step(mod, step, index, total) {
      let notice;
      return show(`Step ${index} of ${total}: ${step.title}`, (answer) => ({
        draw: (props) => {
          let body;
          try {
            body = step.render(mod, props);
          } catch (error) {
            body = Text({ color: "error", wrap: "wrap", children: `The ${step.title} step could not draw: ${messageOf(error)}` });
          }
          const next = async () => {
            try {
              if (await step.isDone(mod))
                return answer(true);
              notice = { color: "warning", text: `Finish ${step.title} first.` };
            } catch (error) {
              notice = { color: "error", text: `The ${step.title} step's isDone failed: ${messageOf(error)}` };
            }
            await send({ redraw: true, changed: [installView] });
          };
          return dialog(Text({ children: [Text({ bold: true, children: step.title }), Text({ dimColor: true, children: `  (${index} of ${total})` })] }), body, ...notice === undefined ? [] : [Text({ color: notice.color, wrap: "wrap", children: notice.text })], actions(filledButton({ key: "next", hotkey: "x", variant: "primary", label: index === total ? "Finish" : "Next", onPress: () => void next() }), filledButton({ key: "not-now", hotkey: "n", label: "Not now", onPress: () => answer(false) })));
        }
      }), false);
    },
    async close() {
      question?.cancel();
      question = undefined;
      if (!isOpen)
        return;
      isOpen = false;
      isSeen = false;
      await send({ requests: [{ close: installView }] }).catch(log("the install view stayed open"));
    },
    changed() {
      if (question !== undefined && isOpen)
        redraw();
    },
    shown: () => new Promise((resolve) => void waitingForShow.push(resolve)),
    collect
  };
}

// node_modules/@cmodjs/core/runtime/options.js
class MissingOptions extends Error {
  keys;
  titles;
  constructor(keys, titles) {
    super(`it needs ${listed(titles)}`);
    this.keys = keys;
    this.titles = titles;
  }
}
function createOptions({ name, declared, fromClaude, claude, report, changed }) {
  let values = merged2(declared, fromClaude, {}, new Set);
  let locked;
  let loadedRoot;
  const readLocked = async () => {
    if (Object.keys(declared).length === 0)
      return new Set;
    const rows = await claude.config.list().catch((error) => {
      claude.ui.warn("options:config", `${name} could not read /config, so a project's options.json may override a value your organization set: ${messageOf(error)}`);
      return [];
    });
    return new Set(rows.filter((row) => row.isLocked && row.key.startsWith(`${name}.`)).map((row) => row.key.slice(name.length + 1)));
  };
  const readProject = async (root) => {
    const path = `${projectConfigFolder(root, name)}/options.json`;
    if (!await claude.fs.exists(path))
      return {};
    const { values: kept, ignored } = projectOptionsOf(name, declared, await claude.fs.read(path));
    for (const reason of ignored)
      report({ id: `options:${path} ${reason}`, message: `Ignores part of ${path}`, description: `${path} ${reason}` });
    return kept;
  };
  return {
    get values() {
      return values;
    },
    get missing() {
      return Object.entries(declared).filter(([key, option]) => option.default === undefined && isUnset(values[key])).map(([key]) => key);
    },
    async load(root) {
      if (Object.keys(declared).length === 0)
        return;
      locked ??= await readLocked();
      const project = await readProject(root);
      const isFirst = loadedRoot === undefined;
      loadedRoot = root;
      const next = merged2(declared, fromClaude, project, locked);
      if (!isFirst && JSON.stringify(next) === JSON.stringify(values))
        return;
      values = next;
      if (!isFirst)
        changed();
    }
  };
}
function merged2(declared, fromClaude, project, locked) {
  return Object.freeze(Object.fromEntries(Object.entries(declared).map(([key, option]) => [key, valueOf(key, option, fromClaude[key], project, locked)])));
}
function valueOf(key, option, own, project, locked) {
  if (locked.has(key))
    return own;
  if (Object.hasOwn(project, key))
    return project[key];
  if (!isUnset(own) && fitsOption(option, own) === undefined)
    return Array.isArray(own) ? Object.freeze([...own]) : own;
  return option.default ?? (option.type === "list" ? Object.freeze([]) : option.type === "number" ? undefined : "");
}

// node_modules/@cmodjs/core/runtime/toaster.js
var failedMethod = "cmod:failed";
var githubRepository = /^https:\/\/github\.com\/([^/]+\/[^/#?]+?)(?:\.git)?(?:\/issues)?\/?$/;
var linkLimit = 2048;
var hiddenKey = "cmod:hidden-failures";
var failedCallMs = 30000;
var logAgainMs = [1e4, 60000, 300000];
var defaultDuration = 4000;
var visibleToasts = 3;
var columnGap = 2;
var nameColumn = 16;
var spinner = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
var spinnerMs = 100;
var spinFrames = 1e4 / spinnerMs;
var still = "…";
var icons = {
  default: { glyph: " " },
  success: { glyph: "✓", color: "success" },
  info: { glyph: "ℹ", color: "suggestion" },
  warning: { glyph: "⚠", color: "warning" },
  error: { glyph: "✗", color: "error" }
};
function createToaster(claude, name, version) {
  const entries = new Map;
  const hidden = new Map;
  const sent = new Map;
  claude.store.get(hiddenKey).then((saved) => {
    if (typeof saved !== "object" || saved === null)
      return;
    for (const [id, hides] of Object.entries(saved))
      if (typeof hides === "string" && !hidden.has(id))
        hidden.set(id, hides);
  }, (error) => warn("hidden:read", `${name}: could not read the failures you hid: ${messageOf(error)}`));
  let lastId = 0;
  let frame = 0;
  let spinning;
  let isHeld = false;
  let showsAll = false;
  let bandId;
  const isLoading = (entry) => entry.type === "loading" || entry.trying !== undefined;
  const isSpinning = (entry) => entry.spinsFrom !== undefined && frame - entry.spinsFrom < spinFrames;
  const changed = () => {
    for (const entry of entries.values())
      entry.spinsFrom = isLoading(entry) ? entry.spinsFrom ?? frame : undefined;
    const spins = [...entries.values()].some(isSpinning);
    if (spins && spinning === undefined) {
      spinning = claude.clock.every(spinnerMs, () => {
        frame += 1;
        changed();
      });
    }
    if (!spins && spinning !== undefined) {
      spinning.cancel();
      spinning = undefined;
    }
    if (entries.size <= visibleToasts)
      showsAll = false;
    claude.ui.invalidate("ui.render");
  };
  const disarm = (entry) => {
    entry.timer?.cancel();
    entry.timer = undefined;
  };
  const arm = (entry) => {
    const duration = entry.options.duration ?? defaultDuration;
    if (entry.timer !== undefined || entry.type === "loading" || entry.isOpen || !Number.isFinite(duration))
      return;
    entry.timer = claude.clock.after(duration, () => {
      entry.timer = undefined;
      if (isHeld)
        arm(entry);
      else
        dismiss(entry.id);
    });
  };
  const dismiss = (id) => {
    if (id === undefined)
      sent.clear();
    else
      sent.delete(String(id));
    const shownBefore = entries.size;
    for (const entry of entries.values()) {
      if (id !== undefined && entry.id !== id && !entry.merged.has(String(id)))
        continue;
      for (const merged of entry.merged.keys())
        sent.delete(merged);
      disarm(entry);
      entries.delete(entry.id);
    }
    if (entries.size < shownBefore)
      changed();
  };
  const put = (type, message, options, actions, hides) => {
    const id = options.id ?? (lastId += 1);
    const previous = entries.get(id);
    if (previous?.trying !== undefined && type === "loading") {
      previous.trying = options.description ?? message;
      changed();
      return id;
    }
    if (previous !== undefined)
      disarm(previous);
    const reporting = hides !== undefined && previous?.hides === hides ? previous.reporting : undefined;
    const entry = { id, type, message, options, actions, ...hides === undefined ? {} : { hides }, merged: new Map, count: 1, at: new Date, isOpen: previous?.isOpen ?? false, reporting, timer: undefined };
    if (type === "error" && previous?.message !== message)
      claude.ui.log(`${name}: ${message}${typeof options.description === "string" ? `: ${options.description}` : ""}`, { to: "debug" });
    entries.set(id, entry);
    changed();
    return id;
  };
  const show = (type) => (message, options = {}) => put(type, message, options, options.action === undefined ? [] : [options.action]);
  const hide = (entry) => {
    dismiss(entry.id);
    if (entry.hides === undefined)
      return;
    for (const [id, hides] of [[String(entry.id), entry.hides], ...entry.merged])
      hidden.set(id, hides);
    claude.store.set(hiddenKey, Object.fromEntries(hidden)).catch((error) => warn("hidden:write", `${name}: could not remember the failure you hid: ${messageOf(error)}`));
  };
  const toast = Object.assign(show("default"), {
    success: show("success"),
    info: show("info"),
    warning: show("warning"),
    error: show("error"),
    loading: show("loading"),
    dismiss,
    promise(task, messages) {
      const id = show("loading")(messages.loading, messages.id === undefined ? {} : { id: messages.id });
      const settled = Promise.resolve().then(() => typeof task === "function" ? task() : task).then((value) => {
        show("success")(typeof messages.success === "function" ? messages.success(value) : messages.success, { id });
        return value;
      }, (error) => {
        show("error")(typeof messages.error === "function" ? messages.error(error) : messages.error, { id });
        throw error;
      });
      settled.catch(() => {
        return;
      });
      return id;
    }
  });
  const copy = async (text) => {
    const copied = await claude.ui.copy({ text });
    if (!copied.isCopied)
      throw new Error(copied.reason);
  };
  const press = (entry, run) => () => void Promise.resolve().then(run).catch((error) => fail({ id: `press:${entry.id}`, message: `${entry.message}: the press failed`, error, isCritical: true }));
  const logFailure = (failure) => claude.cmod.call({ to: cmodPluginName, method: failedMethod, input: failure });
  const modVersion = () => claude.fs.read(`${claude.plugin.root}/.claude-plugin/plugin.json`).then((text) => String(JSON.parse(text).version)).catch((failure) => `unknown (${messageOf(failure)})`);
  const detailsOf = (version, at, text) => `${name} ${version}, @cmodjs/core ${coreVersion}, at ${at.toISOString()}
${text}`;
  const warned = new Map;
  const warn = (id, text) => {
    claude.ui.log(text, { to: "debug" });
    const at = new Date;
    const repeat = `${text}
${at.toISOString().slice(0, 16)}`;
    if (warned.get(id) === repeat)
      return;
    warned.set(id, repeat);
    claude.clock.after(0, () => {
      (async () => {
        const version = await modVersion();
        await logFailure({ mod: name, id, message: text, details: detailsOf(version, at, text), at: at.toISOString(), isCritical: false, root: claude.plugin.root, level: "warning", version, core: coreVersion });
      })().catch(() => {
        return;
      });
    });
  };
  const showsToast = async (failure, isShown) => {
    const call = { isSettled: false };
    try {
      const logged = logFailure(failure).finally(() => void (call.isSettled = true));
      const answer = await (isShown ? logged : beforeDeadline(claude.clock, { ms: failedCallMs }, failedMethod, () => logged));
      if (isObject(answer) && typeof answer["showsToast"] === "boolean")
        return answer["showsToast"];
      throw new Error(`cmod answered ${answer === undefined ? "nothing" : JSON.stringify(answer)}, not { showsToast: true or false }`);
    } catch (error) {
      if (!call.isSettled || isUnanswered(error))
        return "unanswered";
      claude.ui.log(`${name}: cmod kept no Log of ${failure.id}, so it shows the toast: ${messageOf(error)}`, { to: "debug" });
      return;
    }
  };
  const fail = ({ id, message, error, description = error === undefined || describe(error) === message ? undefined : describe(error), retry, isCritical = false, root = claude.plugin.root }) => {
    if (!isCritical && (isUnanswered(error) || isStoppedFromOutside(error))) {
      warn(id, `${name}: ${message}: ${describe(error)}`);
      return id;
    }
    const hides = `${version() ?? ""}
${message}
${error === undefined ? "" : describe(error)}`;
    const at = new Date;
    const repeat = `${hides}
${description ?? ""}
${at.toISOString().slice(0, 16)}`;
    if (sent.get(id) === repeat)
      return id;
    sent.set(id, repeat);
    const stack = error instanceof Error && error.stack !== undefined ? `

${error.stack}` : "";
    const details = async (failedAt) => detailsOf(await modVersion(), failedAt, `${message}${description === undefined ? "" : `
${description}`}${stack}`);
    const logged = async (tries = 0) => {
      const contact = await contactOf(claude);
      const version = await modVersion();
      const failure = { mod: name, id, message, details: detailsOf(version, at, `${message}${description === undefined ? "" : `
${description}`}${stack}`), at: at.toISOString(), isCritical, root, ...contact === undefined ? {} : { contact }, level: "error", version, core: coreVersion };
      const shows = await showsToast(failure, isCritical);
      const wait = logAgainMs[tries];
      if (shows === "unanswered" && wait !== undefined)
        return void claude.clock.after(wait, () => void logged(tries + 1));
      if (shows === "unanswered")
        claude.ui.log(`${name}: cmod did not answer ${logAgainMs.length + 1} times, so ${id} reached no Log and shows its toast`, { to: "debug" });
      if (isCritical)
        return;
      if (shows !== false)
        return show();
      claude.ui.log(`${name}: ${message}${description === undefined ? "" : `: ${description}`}`, { to: "debug" });
    };
    const show = () => {
      if (hidden.get(id) === hides)
        return;
      hidden.delete(id);
      const own = entries.get(id);
      const text = description ?? message;
      const shown = own === undefined ? [...entries.values()].find((entry) => entry.hides !== undefined && entry.trying === undefined && (entry.options.description ?? entry.message) === text) : own.hides === hides && own.trying === undefined && own.options.description === description ? own : undefined;
      if (shown !== undefined) {
        if (shown !== own)
          shown.merged.set(id, hides);
        shown.count += 1;
        shown.at = new Date;
        changed();
        return;
      }
      const actions = [{ label: "Report", onClick: startReporting }, ...retry === undefined ? [] : [{ label: "Retry", onClick: tryAgain }], ...fixes];
      put("error", message, { id, ...description === undefined ? {} : { description }, duration: Infinity }, actions, hides);
    };
    const startReporting = async () => {
      const shown = entries.get(id);
      if (shown === undefined)
        return;
      shown.reporting = { contact: await contactOf(claude), details: await details(shown.at) };
      disarm(shown);
      changed();
      if (bandId === undefined)
        return;
      const focused = await claude.ui.focus({ requestId: bandId, key: `toast:${id}:ask-claude` });
      if ("deny" in focused)
        warn("report:focus", `${name}: the Report choices did not take the keys: ${String(focused.deny)}`);
    };
    const tryAgain = async () => {
      const shown = entries.get(id);
      if (shown === undefined || retry === undefined || shown.trying !== undefined)
        return;
      shown.trying = "Starting";
      changed();
      try {
        await retry();
      } finally {
        if (entries.get(id) === shown) {
          shown.trying = undefined;
          changed();
        }
      }
    };
    const fixes = [
      { sentence: installFix, label: "Plugins", onClick: () => claude.command.run({ command: "plugin" }) },
      { sentence: secretFix, label: "Open /config", onClick: () => claude.command.run({ command: "config" }) }
    ].filter(({ sentence }) => `${message}
${description ?? ""}`.includes(sentence));
    if (isCritical)
      show();
    claude.clock.after(0, () => void logged());
    return id;
  };
  const toggle = (entry) => () => {
    entry.isOpen = !entry.isOpen;
    disarm(entry);
    changed();
  };
  const row = (entry, columns) => {
    const { description } = entry.options;
    const isText = typeof description === "string";
    const icon = entry.type === "loading" || entry.trying !== undefined ? { glyph: isSpinning(entry) ? spinner[frame % spinner.length] : still, color: "claude" } : icons[entry.type];
    const message = isText ? Button({ plain: true, key: `toast:${entry.id}:open`, label: entry.message, onPress: toggle(entry) }) : Text({ children: entry.message });
    const details = !isText ? description : Text({ dimColor: true, wrap: entry.isOpen ? "wrap" : "truncate-end", children: entry.isOpen ? description : firstLine(description) });
    const fixed = (child) => Box({ flexShrink: 0, children: child });
    const close = Button({ plain: true, dimColor: true, key: `toast:${entry.id}:close`, label: "✕", onPress: () => hide(entry) });
    const actions = entry.actions.map((action, index) => Button({ plain: true, key: `toast:${entry.id}:${index === 0 ? "action" : `action-${index}`}`, label: action.label, onPress: press(entry, action.onClick) }));
    const time = Text({ dimColor: true, children: entry.count > 1 ? `${clockTime(entry.at)} · ${entry.count} times` : clockTime(entry.at) });
    const buttons = actions.length === 0 ? [] : [Box({ gap: columnGap, flexWrap: "wrap", children: [...actions, time].map(fixed) })];
    const trying = entry.trying === undefined ? undefined : Box({ gap: 1, children: [Text({ dimColor: true, children: "Trying again:" }), typeof entry.trying === "string" ? Text({ dimColor: true, wrap: "truncate-end", children: entry.trying }) : entry.trying] });
    const text = details === undefined ? [] : [trying ?? details];
    const under = trying !== undefined && details === undefined ? [trying] : entry.reporting === undefined ? buttons : reportChoices(entry, entry.reporting);
    return Box({
      width: columns,
      gap: columnGap,
      justifyContent: "space-between",
      children: [
        Box({
          gap: columnGap,
          flexShrink: 1,
          children: [
            fixed(Text({ ...icon.color === undefined ? {} : { color: icon.color }, children: icon.glyph })),
            fixed(Text({ dimColor: true, children: name.padEnd(nameColumn) })),
            Box({ flexDirection: "column", flexShrink: 1, children: [message, ...text, ...under] })
          ]
        }),
        fixed(close)
      ]
    });
  };
  const reportChoices = (entry, { contact, details, status }) => {
    const say = (said) => {
      entry.reporting = { contact, details, status: said };
      changed();
    };
    const back = () => {
      entry.reporting = undefined;
      changed();
    };
    const askClaude = async () => {
      await claude.prompt.submit({ text: reportPrompt(name, contact, details), asUser: true });
      back();
    };
    const copyError = async () => {
      const copied = await claude.ui.copy({ text: details });
      say(copied.isCopied ? "Copied the error." : `Could not copy it: ${copied.reason}`);
    };
    const report = contact === undefined ? [] : [reportLink(`toast:${entry.id}:report`, contact, name, entry.message, details)];
    return [
      Text({ dimColor: true, children: "Claude writes up the problem and files it with your tools. You approve each step before anything is posted." }),
      Box({
        gap: 2,
        flexWrap: "wrap",
        children: [
          Button({ plain: true, key: `toast:${entry.id}:ask-claude`, label: "Ask Claude to report it", onPress: press(entry, askClaude) }),
          ...report,
          Button({ plain: true, key: `toast:${entry.id}:copy`, label: "Copy the error", onPress: press(entry, copyError) }),
          Button({ plain: true, dimColor: true, key: `toast:${entry.id}:back`, label: "Back", onPress: back })
        ]
      }),
      ...status === undefined ? [] : [Text({ dimColor: true, children: status })]
    ];
  };
  return {
    toast,
    copy,
    fail,
    warn,
    get shown() {
      return [...entries.values()].map(({ type, message, options }) => ({ type, message, ...typeof options.description === "string" ? { description: options.description } : {} }));
    },
    draw(drawn, table, band, drawnIn, markdown) {
      bandId = drawnIn;
      isHeld = band.hasSurvey === true;
      if (isHeld || entries.size === 0)
        return drawn;
      const all = [...entries.values()];
      const hidden = showsAll ? 0 : Math.max(all.length - visibleToasts, 0);
      for (const entry of all.slice(hidden))
        arm(entry);
      const more = Button({
        plain: true,
        dimColor: true,
        key: "toasts:more",
        label: `+${hidden} more`,
        onPress: () => {
          showsAll = true;
          changed();
        }
      });
      return drawWith(table, () => Box({ flexDirection: "column", children: [drawn, ...hidden > 0 ? [more] : [], ...all.slice(hidden).map((entry) => row(entry, band.bodyColumns))] }), markdown);
    }
  };
}
function describe(error) {
  const messages = [];
  for (let cause = error;cause !== undefined; cause = cause instanceof Error ? cause.cause : undefined) {
    const text = messageOf(cause);
    if (!messages.some((earlier) => earlier.includes(text) || text.includes(earlier)))
      messages.push(text);
  }
  return messages.join(`
`);
}
async function contactOf(claude) {
  const manifest = await claude.fs.read(`${claude.plugin.root}/.claude-plugin/plugin.json`).then((text) => JSON.parse(text)).catch((error) => {
    claude.ui.log(`${claude.plugin.name}: could not read whom to report to: ${messageOf(error)}`, { to: "debug" });
    return {};
  });
  const repositoryUrl = isObject(manifest["repository"]) ? manifest["repository"]["url"] : manifest["repository"];
  const repository = [manifest["supportUrl"], repositoryUrl].map((url) => typeof url === "string" ? githubRepository.exec(url)?.[1] : undefined).find((found) => found !== undefined);
  if (repository !== undefined)
    return { kind: "github", repository };
  const author = manifest["author"];
  const address = isObject(author) ? author["email"] : undefined;
  return typeof address === "string" && address !== "" ? { kind: "email", address } : undefined;
}
function reportLink(key, contact, name, message, details) {
  const title = `${name}: ${message}`.slice(0, 120);
  const linkOf = (body) => contact.kind === "github" ? `https://github.com/${contact.repository}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}` : `mailto:${contact.address}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  let body = details;
  while (linkOf(body).length > linkLimit && body.length > 0)
    body = `${body.slice(0, Math.floor(body.length * 0.8))}…`;
  return Button({ plain: true, key, href: linkOf(body), label: contact.kind === "github" ? "Report it on GitHub (opens your browser)" : "Email the author (opens your mail app)" });
}
function reportPrompt(name, contact, details) {
  const where = contact === undefined ? `${name} names no place to report it, so find its author from its plugin.json or its marketplace.` : contact.kind === "github" ? `Report it as an issue on https://github.com/${contact.repository}.` : `Email it to ${contact.address}.`;
  return `The ${name} mod failed. Report it to its author. ${where} First check whether it is reported already, and add to that report instead of filing a new one. Show me the report before you post it.

${details}`;
}
function clockTime(at) {
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

// node_modules/@cmodjs/core/runtime/redraw.js
var restMs = 60000;
var touchMs = 30000;
var settleMs = 5000;
function listening() {
  const failures = new Map;
  return {
    add(listener, failed) {
      failures.set(listener, failed);
      return { remove: () => void failures.delete(listener) };
    },
    tell(value) {
      for (const [listener, failed] of failures) {
        try {
          Promise.resolve(listener(value)).catch(failed);
        } catch (error) {
          failed(error);
        }
      }
    }
  };
}
function createRedraw(claude, failed = () => {
  return;
}) {
  let isActive = true;
  let isOpen = false;
  let isTouched = false;
  const held = new Map;
  const repeats = new Set;
  let beating;
  let touching;
  let isVisible = true;
  const activeListeners = listening();
  const visibleListeners = listening();
  const isFull = () => isActive || isOpen || isTouched;
  const flush = () => {
    const actions = [...held.values()];
    held.clear();
    for (const action of actions)
      Promise.resolve(action(true)).catch(failed);
  };
  const runOf = (repeat) => {
    claude.clock.now().then((at) => repeat.lastAt = at);
    return Promise.resolve(repeat.run()).catch(failed);
  };
  const own = (repeat, firstMs) => {
    repeat.own?.cancel();
    repeat.own = claude.clock.after(firstMs, () => {
      runOf(repeat);
      repeat.own = claude.clock.every(repeat.ms, () => void runOf(repeat));
    });
  };
  const beat = async () => {
    const at = await claude.clock.now();
    const due = [...repeats].filter((repeat) => repeat.lastAt + repeat.ms < at + restMs);
    for (const repeat of due)
      repeat.lastAt = at;
    const runs = Promise.allSettled(due.map((repeat) => Promise.resolve(repeat.run()).catch(failed)));
    let waiting;
    await Promise.race([runs, new Promise((resolve) => waiting = claude.clock.after(settleMs, resolve))]);
    waiting?.cancel();
    flush();
  };
  const settled = (wasFull) => {
    if (isFull()) {
      beating?.cancel();
      beating = undefined;
      flush();
      if (!wasFull)
        claude.clock.now().then((at) => repeats.forEach((repeat) => own(repeat, Math.max(0, repeat.lastAt + repeat.ms - at))));
    } else if (wasFull) {
      for (const repeat of repeats)
        repeat.own?.cancel();
      beating = claude.clock.every(restMs, () => void beat());
      beat();
    }
  };
  const hold = (key, action) => {
    if (isFull())
      return void Promise.resolve(action(false)).catch(failed);
    held.set(key, action);
  };
  const every = (ms, run) => {
    const repeat = { ms, run, lastAt: 0 };
    repeats.add(repeat);
    claude.clock.now().then((at) => repeat.lastAt ||= at);
    if (isFull())
      own(repeat, ms);
    return {
      cancel() {
        repeat.own?.cancel();
        repeats.delete(repeat);
      }
    };
  };
  const invalidate = () => claude.ui.invalidate("ui.render");
  const now = () => {
    held.delete("ui.render");
    invalidate();
  };
  const redraw = () => hold("ui.render", invalidate);
  const methods = {
    now,
    hold,
    every,
    isResting: () => !isFull(),
    touch() {
      const wasFull = isFull();
      isTouched = true;
      touching?.cancel();
      touching = claude.clock.after(touchMs, () => {
        const wasFull = isFull();
        isTouched = false;
        settled(wasFull);
      });
      settled(wasFull);
    },
    tell(pace) {
      const wasFull = isFull();
      const before = isActive;
      const wasVisible = isVisible;
      isActive = pace.isActive;
      isVisible = pace.isVisible !== false;
      isOpen = pace.isOpen;
      settled(wasFull);
      if (before !== isActive)
        activeListeners.tell(isActive);
      if (wasVisible !== isVisible)
        visibleListeners.tell(isVisible);
    },
    onActiveChange: activeListeners.add,
    onVisibleChange: visibleListeners.add
  };
  return Object.defineProperties(Object.assign(redraw, methods), { isActive: { get: () => isActive, enumerable: true }, isVisible: { get: () => isVisible, enumerable: true } });
}

// node_modules/@cmodjs/core/runtime/hotkeys.js
async function readCombos(claude, configRoot) {
  if (configRoot === undefined)
    return new Map;
  const text = await claude.fs.read(`${configRoot}/keybindings.json`).catch(ifMissing("{}"));
  try {
    return boundCombos(JSON.parse(text));
  } catch (error) {
    claude.ui.warn("hotkeys:read", `${configRoot}/keybindings.json is not JSON, so cmod reads no combos from it: ${messageOf(error)}`);
    return new Map;
  }
}
async function createHotkeys({ name, declared, configRoot, claude, router, answerInput, report }) {
  const entries = Object.entries(declared);
  if (entries.length === 0)
    return {};
  const combos = await readCombos(claude, configRoot);
  const listeners = new Map;
  const commands = new Map;
  for (const [hotkey, { title }] of entries) {
    listeners.set(hotkey, new Set);
    claude.command.register({ name: hotkeyCommand(name, hotkey), description: title, immediate: true }).then(({ command }) => void commands.set(command, hotkey), (error) => report({ id: `hotkey:${hotkey}`, message: `The ${title} hotkey is not added`, error }));
  }
  router.add("command.run", async (e, next) => {
    const hotkey = commands.get(e.command);
    if (hotkey === undefined)
      return next(e);
    return answerInput(async () => {
      for (const listener of listeners.get(hotkey) ?? []) {
        try {
          await listener();
        } catch (error) {
          report({ id: `hotkey:${hotkey}`, message: `The ${declared[hotkey]?.title ?? hotkey} hotkey failed`, error, isCritical: true });
        }
      }
      return {};
    }, () => next(e));
  });
  return Object.fromEntries(entries.map(([hotkey, { title }]) => [
    hotkey,
    {
      title,
      combo: combos.get(hotkeyCommand(name, hotkey)),
      onPress(listener) {
        listeners.get(hotkey)?.add(listener);
        return { remove: () => void listeners.get(hotkey)?.delete(listener) };
      }
    }
  ]));
}

// node_modules/@cmodjs/core/runtime/drawing-rules.js
var oncePerKey = new Set(["Input", "Select", "Markdown", "Client", "Raster", "Image"]);
function refusal(tree, inside) {
  const seen = new Set;
  for (const { type, key } of nodesIn(tree, inside)) {
    if (!oncePerKey.has(type) || typeof key !== "string")
      continue;
    if (seen.has(`${type}\x00${key}`))
      return `${type} "${key}" is drawn twice; each takes its own key`;
    seen.add(`${type}\x00${key}`);
  }
  const [hovering] = hoversOutsideKeys(tree, inside, false);
  if (hovering === undefined)
    return;
  return `${hovering.type}${typeof hovering.key === "string" ? ` "${hovering.key}"` : ""} hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`;
}
function insideData(node) {
  if (typeof node !== "object" || node === null || Array.isArray(node))
    return;
  const { $cmodElement: type, props } = node;
  if (typeof type !== "string")
    return;
  const fields = typeof props === "object" && props !== null ? props : {};
  return { type, key: fields["key"], hover: fields["hover"], children: [fields["children"]].flat(Number.POSITIVE_INFINITY) };
}
function* nodesIn(node, inside) {
  for (const each of [node].flat(Number.POSITIVE_INFINITY)) {
    const drawn = inside(each);
    if (drawn === undefined)
      continue;
    yield drawn;
    for (const child of drawn.children)
      yield* nodesIn(child, inside);
  }
}
function* hoversOutsideKeys(node, inside, isInKeyedBox) {
  for (const each of [node].flat(Number.POSITIVE_INFINITY)) {
    const drawn = inside(each);
    if (drawn === undefined)
      continue;
    const isKeyed = isInKeyedBox || drawn.type === "Box" && typeof drawn.key === "string";
    if (typeof drawn.hover === "object" && drawn.hover !== null && !("scope" in drawn.hover) && !isKeyed)
      yield drawn;
    for (const child of drawn.children)
      yield* hoversOutsideKeys(child, inside, isKeyed);
  }
}

// node_modules/@cmodjs/core/runtime/widgets.js
var areaComponents = { abovePrompt: "AbovePrompt", belowPrompt: "PromptHint", working: "Spinner", turnEnd: "TurnDuration", dashboard: "Pane" };

// node_modules/@cmodjs/core/runtime/parts.js
function componentOf2(input) {
  if (input["turn"] !== undefined)
    return "TurnDuration";
  const area = input["area"];
  return typeof area === "string" && area in areaComponents ? areaComponents[area] : "Pane";
}
function componentsOf(inputs) {
  return [...new Set(inputs.map(componentOf2))];
}
function partOf(input) {
  const id = input["widget"] ?? input["page"];
  return typeof id === "string" ? id : undefined;
}
var layoutInputs = new Set(["columns", "isFocused", "surface"]);
function shownAs(mod, input) {
  const part = Object.entries(input).filter(([key]) => !layoutInputs.has(key)).map(([key, value]) => [key, key === "turn" && isObject(value) && isObject(value["prompt"]) ? value["prompt"]["id"] : value]);
  return `${mod}\x00${JSON.stringify(part)}`;
}
var keptDrawings = 200;
var treeOf = (data) => data === null || data === undefined ? undefined : ("tree" in data) ? data.tree : data.app;
var refilledParts = 20;
function remember(kept, key, value) {
  kept.delete(key);
  kept.set(key, value);
  const [oldest] = kept.keys();
  if (kept.size > keptDrawings && oldest !== undefined)
    kept.delete(oldest);
}
function drawnParts({ claude, report, press }) {
  const drawn = new Map;
  const drawing = new Map;
  const shownBy = new Map;
  const lastGood = new Map;
  const generations = new Map;
  let forgotten = 0;
  const keyOf = (mod, cached) => `${mod}\x00${cached}`;
  const generationOf = (mod, part) => Math.max(generations.get(mod) ?? 0, part === undefined ? 0 : generations.get(keyOf(mod, part)) ?? 0);
  const toldRefusals = new Set;
  const asked = new Map;
  const unanswered = new Set;
  const draw = (mod, cached, input, name, isRefill) => {
    const key = keyOf(mod, cached);
    const part = partOf(input);
    const shown = shownAs(mod, input);
    remember(shownBy, key, shown);
    remember(asked, key, { mod, cached, input, name });
    const generation = generationOf(mod, part);
    if (drawn.get(key)?.generation === generation)
      return;
    const keep = (data, failure, isInstalling = false) => {
      const before = drawn.get(key);
      const isChanged = before === undefined || before.failure !== failure || JSON.stringify(treeOf(before.data)) !== JSON.stringify(treeOf(data));
      const rule = data === null || !("tree" in data) ? undefined : refusal(data.tree, insideData);
      const told = `${mod}\x00${part ?? ""}\x00${rule}`;
      if (rule !== undefined && !toldRefusals.has(told)) {
        toldRefusals.add(told);
        report(`refused:${mod}/${part ?? "markdown"}`, `${name} drew what Claude Code refuses`, new Error(rule));
      }
      remember(drawn, key, { data, ...failure === undefined ? {} : { failure }, ...rule === undefined ? {} : { refusal: rule }, ...isInstalling ? { isInstalling: true } : {}, generation });
      if (data !== null && rule === undefined)
        remember(lastGood, shown, data);
      if (generationOf(mod, part) !== generation)
        claude.ui.invalidate("ui.render");
      return isChanged;
    };
    const pending = drawing.get(key) ?? claude.cmod.call({ to: mod, method: partMethods.draw, input }).then((data) => (unanswered.delete(key), keep(data ?? null)), (error) => {
      if (isStillInstalling(mod, error))
        return keep(drawn.get(key)?.data ?? null, undefined, true);
      if (isRefill && isUnanswered(error))
        return true;
      if (!isUnanswered(error)) {
        report(`draw:${mod}`, `${name} drew nothing`, error);
        return keep(drawn.get(key)?.data ?? null, messageOf(error));
      }
      if (!unanswered.has(key))
        report(`draw:${mod}`, `${name} drew nothing`, error);
      unanswered.add(key);
      return false;
    }).finally(() => drawing.delete(key));
    drawing.set(key, pending);
    return pending;
  };
  const fill = (mod, cached, input, name) => draw(mod, cached, input, name, false);
  return {
    fill,
    element(mod, cached, keyPrefix, name, reportId) {
      const key = keyOf(mod, cached);
      const entry = drawn.get(key);
      const shown = shownBy.get(key) ?? "";
      if (entry !== undefined)
        remember(drawn, key, entry);
      const data = entry !== undefined && entry.data !== null && entry.refusal === undefined ? entry.data : lastGood.get(shown);
      if (data === undefined || !("tree" in data))
        return;
      remember(lastGood, shown, data);
      if (data.tree === null)
        return null;
      try {
        return elementOf(data.tree, keyPrefix, (handler, args) => press(mod, { draw: data.draw, handler, args }));
      } catch (error) {
        report(reportId, `${name} could not draw`, error);
        return;
      }
    },
    app(mod, cached) {
      const data = drawn.get(keyOf(mod, cached))?.data;
      return data !== null && data !== undefined && "app" in data ? data.app : undefined;
    },
    failure(mod, cached) {
      return drawn.get(keyOf(mod, cached))?.failure;
    },
    emptyReason(mod, cached) {
      const key = keyOf(mod, cached);
      const entry = drawn.get(key);
      if (entry === undefined)
        return { kind: unanswered.has(key) ? "failed" : "waiting" };
      if (entry.failure !== undefined)
        return { kind: "failed" };
      if (entry.refusal !== undefined)
        return { kind: "refused", rule: entry.refusal };
      if (entry.isInstalling === true && entry.data === null)
        return { kind: "installing" };
      return treeOf(entry.data) === null ? { kind: "null" } : { kind: "waiting" };
    },
    forget(mod, ids) {
      forgotten += 1;
      for (const key of ids?.map((id) => keyOf(mod, id)) ?? [mod])
        generations.set(key, forgotten);
    },
    async refill(mod) {
      const stale = [...asked].filter(([key, each]) => each.mod === mod && drawn.get(key)?.generation !== generationOf(mod, partOf(each.input))).map(([, each]) => each);
      if (stale.length === 0)
        return [];
      if (stale.some(({ input }) => ("markdown" in input)))
        return "everything";
      if (stale.some(({ input }) => input["turn"] !== undefined) || stale.length > refilledParts)
        return componentsOf(stale.map(({ input }) => input));
      await new Promise((resolve) => claude.clock.after(0, resolve));
      const changes = await Promise.all(stale.map(({ cached, input, name }) => draw(mod, cached, input, name, true) ?? false));
      return componentsOf(stale.filter((_, index) => changes[index] === true).map(({ input }) => input));
    }
  };
}

// node_modules/@cmodjs/core/runtime/watches.js
import { picomatch } from "./cmod-vendor.js";

// node_modules/@cmodjs/core/runtime/watched-files.js
function isUnder(path, root) {
  return path === root || path.startsWith(root === "/" ? "/" : `${root}/`);
}

// node_modules/@cmodjs/core/runtime/watches.js
function createWatches(files, report) {
  return {
    add(paths, listener) {
      const watched = paths.map((path) => {
        const scanned = picomatch.scan(path);
        if (!scanned.isGlob)
          return { root: path, isMatch: (changed) => isUnder(changed, path) };
        const isMatch = picomatch(path, { dot: true });
        return { root: scanned.base === "" ? "/" : scanned.base, isMatch: (changed) => isMatch(changed) };
      });
      const roots = [...new Set(watched.map(({ root }) => root))];
      const heard = (change) => {
        if ("error" in change) {
          subscription.remove();
          report({ id: "fs:onChange", message: "Could not read the files fs.onChange watches", error: new Error(change.error) });
          return;
        }
        if (roots.find((root) => watched.some((each) => each.root === root && each.isMatch(change.path))) !== change.root)
          return;
        Promise.resolve().then(() => listener({ path: change.path, type: change.type })).catch((error) => report({ id: "fs:onChange", message: "The fs.onChange listener failed", error }));
      };
      const listened = roots.map((root) => files().onChange({ root }, heard));
      const subscription = { remove: () => listened.forEach((each) => each.remove()) };
      return subscription;
    }
  };
}

// node_modules/@cmodjs/core/ui/palette.js
var themePalette = {
  foreground: "text",
  background: "inverseText",
  mutedForeground: "inactive",
  border: "subtle",
  input: "promptBorder",
  primary: "claude",
  accent: "userMessageBackground",
  info: "suggestion",
  success: "success",
  warning: "warning",
  destructive: "error"
};
var ansiPalettes = {
  "dark-ansi": { ...themePalette, mutedForeground: "ansi:whiteBright", input: "ansi:white", border: "ansi:blackBright" },
  "light-ansi": { ...themePalette, mutedForeground: "ansi:black", input: "ansi:blackBright", border: "ansi:white" }
};
function paletteOf(theme) {
  return ansiPalettes[theme] ?? themePalette;
}

// node_modules/@cmodjs/core/ui/components.js
var palette = () => paletteOf(drawnIn().theme);
var toneTokens = { info: "info", success: "success", warning: "warning", critical: "destructive" };
var textOf2 = (tone) => tone === "neutral" ? { dimColor: true } : { color: palette()[toneTokens[tone]] };
var Tabs = hostComponent("Tabs", ({ tabs, selected, onSelect, children }) => ({
  key: "",
  tabs: tabs.map(({ key, label, hotkey }) => ({ key, label, ...hotkey === undefined ? {} : { hotkey }, isSelected: key === selected, onSelect: () => onSelect(key) })),
  ...children === undefined ? {} : { children }
}), ({ key: prefix, tabs, children }) => {
  const row = tabs.map(({ key, label, hotkey, isSelected, onSelect }) => isSelected ? Text({ children: [...hotkey === undefined ? [] : [Text({ color: palette().primary, children: hotkey }), ": "], Text({ bold: true, underline: true, children: label })] }) : Button({ plain: true, dimColor: true, key: `${prefix}tab:${key}`, ...hotkey === undefined ? {} : { hotkey }, label, onPress: onSelect }));
  return Box({ flexDirection: "column", gap: 1, children: [Box({ gap: 3, children: row }), children] });
});
var Split = hostComponent("Split", ({ children }) => ({ children }), ({ children }) => {
  const width = `${Math.floor(100 / Math.max(children.length, 1))}%`;
  return Box({ gap: 1, children: children.map((child) => Box({ width, children: child })) });
});
var Panel = hostComponent("Panel", ({ title, description, actions, children }) => ({ title, ...description === undefined ? {} : { description }, ...actions === undefined ? {} : { actions }, ...children === undefined ? {} : { children } }), ({ title, description, actions, children }) => {
  const header = description === undefined && actions === undefined ? [] : [Box({ justifyContent: "space-between", columnGap: 2, flexWrap: "wrap", children: [Text({ dimColor: true, wrap: "wrap", children: description ?? "" }), ...actions === undefined ? [] : [Box({ gap: 2, flexShrink: 0, children: actions })]] })];
  return Box({
    flexDirection: "column",
    flexGrow: 1,
    children: [
      Box({ flexDirection: "column", flexGrow: 1, gap: header.length === 0 ? 0 : 1, minWidth: [...title].length + 6, borderStyle: "round", borderColor: palette().border, paddingX: 1, children: [...header, children] }),
      Box({ position: "absolute", top: 0, left: 2, children: Text({ bold: true, wrap: "truncate-end", children: ` ${title} ` }) })
    ]
  });
});
var Toggle = hostComponent("Toggle", ({ label, checked, onChange }) => ({ key: "", label, checked, onToggle: () => onChange(!checked) }), ({ key, label, checked, onToggle }) => Button({ plain: true, key: `${key}toggle:${label}`, label: `${checked ? "[x]" : "[ ]"} ${label}`, onPress: onToggle }));
var cardColumns = 36;
function card(text, isShown) {
  return Box({
    position: "absolute",
    bottom: 1,
    left: 0,
    width: Math.min(text.length + 2, cardColumns),
    ...isShown ? {} : { display: "none", hover: { display: "flex" } },
    backgroundColor: palette().foreground,
    paddingX: 1,
    children: Text({ color: palette().background, wrap: "wrap", children: text })
  });
}
var Tooltip = hostComponent("Tooltip", ({ text, children }) => ({ key: "", text, ...children === undefined ? {} : { children } }), ({ key, text, children }) => Box({ key: `${key}tooltip:${text}`, children: [children, card(text, false)] }));
var Help = hostComponent("Help", ({ text, isOpen, onOpenChange }) => ({ key: "", text, isOpen, onToggle: () => onOpenChange(!isOpen) }), ({ key, text, isOpen, onToggle }) => Box({ key: `${key}help:${text}`, children: [Button({ plain: true, key: `${key}help-button:${text}`, label: "?", onPress: onToggle }), card(text, isOpen)] }));
var Dialog = hostComponent("Dialog", ({ title, children, actions }) => ({ title, actions, ...children === undefined ? {} : { children } }), ({ title, children, actions }) => Box({ flexDirection: "column", gap: 1, paddingX: 1, children: [Text({ bold: true, children: title }), children, Box({ gap: 2, children: actions })] }));
var Pagination = hostComponent("Pagination", ({ page, pages, onPage }) => ({
  page,
  pages,
  ...page > 1 ? { onPrevious: () => onPage(page - 1) } : {},
  ...page < pages ? { onNext: () => onPage(page + 1) } : {}
}), ({ page, pages, onPrevious, onNext }) => Box({
  gap: 2,
  children: [
    onPrevious === undefined ? Text({ dimColor: true, children: "p: Previous" }) : Button({ plain: true, hotkey: "p", label: "Previous", onPress: onPrevious }),
    Text({ dimColor: true, children: `${page} of ${pages}` }),
    onNext === undefined ? Text({ dimColor: true, children: "n: Next" }) : Button({ plain: true, hotkey: "n", label: "Next", onPress: onNext })
  ]
}));
var eighths = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
var roundedLeft = "";
var roundedRight = "";
function filledSections(sections) {
  let reached = 0;
  return sections.map((section) => {
    const filled = Math.min(Math.max(section.value, 0), 100 - reached);
    reached += filled;
    return { ...section, value: filled };
  });
}
var Progress = hostComponent("Progress", ({ width = 24, label, buffer, ...given }) => {
  const sections = "sections" in given ? filledSections(given.sections) : given.tone === undefined ? undefined : filledSections([given]);
  const value = sections === undefined && "value" in given ? Math.min(Math.max(given.value, 0), 100) : (sections ?? []).reduce((sum, each) => sum + each.value, 0);
  const buffered = buffer === undefined ? undefined : Math.min(Math.max(buffer, value), 100);
  return { value, width, ...label === undefined ? {} : { label }, ...sections === undefined ? {} : { sections }, ...buffered === undefined || buffered === value ? {} : { buffer: buffered } };
}, ({ value, width, sections, buffer }) => {
  const isRounded = drawnIn().hasNerdFont && width > 2;
  const colors = palette();
  const cells = isRounded ? width - 2 : width;
  const units = cells * eighths.length;
  let reached = 0;
  const ends = (sections ?? [{ value }]).map((section) => {
    reached += section.value;
    return { end: Math.round(reached / 100 * units), color: "color" in section ? section.color : section.tone === undefined ? colors.primary : section.tone === "neutral" ? colors.mutedForeground : colors[toneTokens[section.tone]] };
  });
  const buffered = Math.round((buffer ?? 0) / 100 * units);
  const colorAt = (unit) => ends.find(({ end }) => unit < end)?.color ?? (unit < buffered ? colors.input : colors.border);
  const drawn = [];
  for (let cell = 0;cell < cells; cell++) {
    const from = cell * eighths.length;
    const left = colorAt(from);
    const right = colorAt(from + eighths.length - 1);
    let edge = 1;
    while (edge < eighths.length && colorAt(from + edge) === left)
      edge++;
    drawn.push(left === right ? { color: left, children: "█" } : { color: left, backgroundColor: right, children: eighths[edge] ?? "█" });
  }
  const capped = isRounded ? [{ color: colorAt(0), children: roundedLeft }, ...drawn, { color: colorAt(units - 1), children: roundedRight }] : drawn;
  return Text({ children: runsOf(capped).map((run) => Text(run)) });
});
function runsOf(cells) {
  const runs = [];
  for (const cell of cells) {
    const last = runs.at(-1);
    if (last !== undefined && last.color === cell.color && last.backgroundColor === cell.backgroundColor && last.children !== roundedLeft && cell.children !== roundedRight)
      last.children += cell.children;
    else
      runs.push({ ...cell });
  }
  return runs;
}
var List = hostComponent("List", ({ label, children }) => ({ label, ...children === undefined ? {} : { children } }), ({ children }) => Box({ flexDirection: "column", children }));
var statusOf = (tone) => tone === undefined ? [] : [tone === "off" ? Text({ dimColor: true, children: "○ " }) : Text({ ...textOf2(tone), children: "● " })];
function treeRow({ key, label, description, leading, trailing, tone, isSelected, depth = 0, isOpen, onToggle, onPress }) {
  const opener = isOpen !== undefined && onToggle !== undefined ? Button({ plain: true, key: `${key}:toggle`, onPress: onToggle, children: Text({ dimColor: true, children: isOpen ? "▾" : "▸" }) }) : Text({ children: " " });
  const shown = Text({ wrap: "truncate-end", ...isSelected === true ? { bold: true } : {}, children: [...statusOf(tone), ...leading === undefined ? [] : [Text({ dimColor: true, children: `${leading} ` })], label] });
  const row = Box({ columnGap: 1, minWidth: 0, children: [opener, onPress === undefined ? shown : Button({ plain: true, key, onPress, children: shown })] });
  const end = [...description === undefined ? [] : [Text({ dimColor: true, children: description })], ...trailing === undefined ? [] : [trailing]];
  if (end.length === 0)
    return Box({ paddingLeft: depth * 2, children: row });
  return Box({ width: "100%", paddingLeft: depth * 2, columnGap: 1, justifyContent: "space-between", children: [row, Box({ flexShrink: 0, columnGap: 1, children: end })] });
}
var ListItem = hostComponent("ListItem", ({ onOpenChange, ...props }) => ({ ...props, ...onOpenChange === undefined || props.isOpen === undefined ? {} : { onToggle: () => onOpenChange(props.isOpen !== true) } }), (props) => {
  const { key, label, description, leading, trailing, tone, isSelected, depth, onPress } = props;
  if (depth !== undefined)
    return treeRow(props);
  const shown = [...statusOf(tone), ...leading === undefined ? [] : [Text({ dimColor: true, children: `${leading} ` })], label, ...description === undefined ? [] : [Text({ dimColor: true, children: ` ${description}` })], ...trailing === undefined ? [] : [" ", trailing]];
  if (isSelected === true || onPress === undefined)
    return Box({ ...isSelected === true ? { backgroundColor: palette().accent } : {}, paddingX: 1, children: Text({ wrap: "truncate-end", ...isSelected === true ? { bold: true } : {}, children: shown }) });
  return Box({ paddingX: 1, children: Button({ plain: true, dimColor: true, key, onPress, children: shown }) });
});
var pillCaps = { start: "", end: "" };
var fillOf = ({ tone, color }) => color ?? (tone === undefined || tone === "neutral" ? palette().mutedForeground : palette()[toneTokens[tone]]);
var Badge = hostComponent("Badge", (given) => ("color" in given) ? { color: given.color, children: given.children } : { tone: given.tone ?? "neutral", children: given.children }, (badge) => {
  const fill = fillOf(badge);
  const body = { backgroundColor: fill, color: palette().background, bold: true };
  if (!drawnIn().hasNerdFont)
    return Text({ ...body, children: [" ", badge.children, " "] });
  return Text({ children: [Text({ color: fill, children: pillCaps.start }), Text({ ...body, children: badge.children }), Text({ color: fill, children: pillCaps.end })] });
});
var wordsOf = (children) => {
  const all = [children].flat(Infinity).filter((each) => each !== null && each !== undefined && typeof each !== "boolean");
  return all.every((each) => typeof each === "string" || typeof each === "number") ? all.join("") : undefined;
};
var Banner = hostComponent("Banner", ({ tone = "info", title, children, actions }) => ({ tone, ...title === undefined ? {} : { title }, ...children === undefined ? {} : { children }, ...actions === undefined ? {} : { actions } }), ({ tone, title, children, actions }) => Box({
  flexDirection: "column",
  children: [
    ...title === undefined ? [] : [Text({ ...textOf2(tone), bold: true, wrap: "wrap", children: title })],
    ...children === undefined ? [] : [wordsOf(children) === undefined ? children : Text({ ...title === undefined ? textOf2(tone) : {}, wrap: "wrap", children: wordsOf(children) })],
    ...actions === undefined ? [] : [Box({ gap: 2, flexShrink: 0, children: actions })]
  ]
}));

// node_modules/@cmodjs/core/runtime/lifecycle.js
var listenMethods = [conversationMethods.subscribe, conversationMethods.watchBefore];
var answeredAtOnce = [...listenMethods, partMethods.draw];
var announcedKey = "cmod:announced";
var cmodUpdatedKey = "cmod:cmod-updated-for";
var installId = "cmod:install";
var askingId = "cmod:asking";
var recordId = "cmod:record";
var downloadId = "cmod:download";
var installRetrySeconds = [2, 4, 8, 16, 32, 64, 128];
var cmodCheckMs = 1000;
var recordCheckMs = 1000;
var drawsPerMs = 1000;
var cmodWaitMs = 60000;
var cmodSlowCheckMs = 1e4;
var startHoldMs = hookMs / 2;
var parentAskMs = 60000;
var parentRetryMs = 1000;
var stallTicks = 3;
var stallMs = 60000;
var settingsLoadMs = 500;
var shellTools = ["Bash", "PowerShell"];
var factsMs = 2000;
var paceOf = (shown) => ({ isActive: shown.isActive !== false, isVisible: shown.isVisible !== false, isOpen: (shown.inApps?.length ?? 0) > 0 });
async function roundsBarEnds(claude) {
  const path = preferencesPath(await cmodStore(claude));
  const text = await claude.fs.read(path).catch(ifMissing(undefined));
  return parsePreferences(text === undefined ? undefined : JSON.parse(text), path).roundsBarEnds;
}
function followDrawnIn(claude, name) {
  let facts = { hasNerdFont: false, theme: "dark" };
  let isNerdFont;
  let readAt = Number.NEGATIVE_INFINITY;
  let isReading = false;
  const read = async (now) => {
    readAt = now;
    isNerdFont ??= claude.env.terminal().then(isNerdFontTerminal);
    const [rounds, rows, isKnown] = await Promise.all([
      roundsBarEnds(claude).catch((error) => (claude.ui.warn("preferences:read", `${name} rounds its bars only in a terminal it knows: ${messageOf(error)}`), false)),
      claude.config.list().catch((error) => (claude.ui.warn("config:read", `${name} draws for a theme with full color: ${messageOf(error)}`), [])),
      isNerdFont
    ]);
    const theme = rows.find((row) => row.key === "theme")?.value;
    const next = { hasNerdFont: rounds || isKnown, theme: typeof theme === "string" ? theme : "dark" };
    const isChanged = next.hasNerdFont !== facts.hasNerdFont || next.theme !== facts.theme;
    facts = next;
    return isChanged;
  };
  return {
    facts: () => facts,
    read: async () => void await read(await claude.clock.now()),
    drawn: () => {
      if (isReading)
        return;
      isReading = true;
      claude.clock.now().then((now) => now - readAt >= factsMs && read(now)).then((isChanged) => isChanged && claude.ui.invalidate("ui.render")).finally(() => void (isReading = false));
    }
  };
}
async function readPlugin(claude) {
  const { name, root } = claude.plugin;
  const read = (path) => claude.fs.read(path).catch(ifMissing(undefined));
  const [manifest, packageJson, store] = await Promise.all([readJson(read, `${root}/.claude-plugin/plugin.json`), readJson(read, `${root}/package.json`), cmodStore(claude)]);
  const own = isObject(packageJson) && typeof packageJson["version"] === "string" ? packageJson["version"] : undefined;
  const version = own ?? (isObject(manifest) && typeof manifest["version"] === "string" ? manifest["version"] : undefined);
  const steps = readSteps(packageJson) ?? {};
  if (name === cmodPluginName) {
    const installed = await newestCmodVersion(claude);
    const isDownloaded = async (own) => installed !== undefined && (isAtLeast(installed, own) || await claude.fs.stat(programPath(store, cmodPluginName, own)).catch(ifMissing(undefined)) !== undefined);
    return { name, root, version, store, steps, isInstalled: version !== undefined && await isDownloaded(version), shouldRecord: false };
  }
  const plugin = { name, root, version, store, steps };
  const record = await readRecord(read, store, name);
  if (Object.keys(steps).length === 0)
    return { ...plugin, isInstalled: true, shouldRecord: record?.version !== version };
  const readStepFile = async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.kind === "file" ? claude.fs.read(path) : undefined;
  const scripts = await scriptsSha256(steps, {
    read: (path) => readStepFile(`${root}/${path}`),
    list: (folder) => filesBelow(claude, `${root}/${folder}`)
  });
  if (version === undefined || record?.scriptsSha256 !== scripts)
    return { ...plugin, isInstalled: false, shouldRecord: false };
  const isInstalled = record.root === root || isAtLeast(record.version, version);
  const modifiedMs = await programModifiedMs(async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.mtimeMs, store, record);
  return { ...plugin, isInstalled, shouldRecord: isInstalled && (record.version !== version || isProgramNewer(record, modifiedMs)) };
}
async function filesBelow(claude, folder) {
  const entries = await claude.fs.list(folder);
  const paths = await Promise.all(entries.map(async ({ name, kind, isLink }) => {
    if (kind === "file" || isLink)
      return [name];
    if (kind === "dir")
      return (await filesBelow(claude, `${folder}/${name}`)).map((path) => `${name}/${path}`);
    return [];
  }));
  return paths.flat();
}
async function readJson(read, path) {
  const text = await read(path);
  if (text === undefined)
    return;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). Fix it, then press Retry.`);
  }
}
function createLifecycle(definition, permissionRoutes = () => {
  return;
}, options = {}, asksPerson = true, serveCmodPlugin) {
  let router = createRouter();
  let startingRouter;
  let phase = "starting";
  let runtime;
  let programs;
  let plugin;
  let activation;
  let mod;
  const openSettings = async () => {
    await claude().cmod.call({ to: cmodPluginName, method: partMethods.changed, input: { requests: [{ settings: true }], isAsked: true } });
  };
  let imports;
  let raise;
  let settingsLoaded;
  let told;
  let markdownIn;
  let failure;
  let pluginOptions = options;
  let drawCount = 0;
  const nextDraw = () => drawCount += 1;
  const installer = createInstaller(definition.name, () => claude(), {
    show: (open, next) => {
      if (phase !== "active")
        runtime?.toaster.toast.dismiss(installId);
      runtime?.toaster.toast.info("Finish setting up", { id: askingId, description: next, duration: Infinity, action: { label: "Continue", onClick: open } });
    },
    hide: () => runtime?.toaster.toast.dismiss(askingId)
  }, nextDraw);
  let shouldRecord = false;
  let recording;
  let missedSessionStart;
  let hasHeardSessionStart = false;
  const heldListens = new Map;
  let settleStart = () => {
    return;
  };
  const startSettled = new Promise((resolve) => settleStart = resolve);
  let installSettled;
  let settleInstall = () => {
    return;
  };
  const whenInstalled = () => phase === "installing" || phase === "waiting" ? installSettled ??= new Promise((resolve) => {
    settleInstall = () => {
      installSettled = undefined;
      resolve();
    };
  }) : undefined;
  const claude = () => {
    if (runtime === undefined)
      throw new Error(`${definition.name}: the lifecycle has not started. registerMod(addHook, mod, options) starts it at session.start.`);
    return runtime.claude;
  };
  const installing = (description) => runtime?.toaster.toast.loading("Installing", { id: installId, ...description === undefined ? {} : { description } });
  const toastFailure = (shown) => runtime?.toaster.fail(shown);
  const fail = (reason, fix, retry, error) => {
    phase = "failed";
    settleInstall();
    failure ??= new Error(`${definition.name}: ${reason}${/[.!?]$/.test(reason) ? "" : "."}${fix === undefined ? "" : ` ${fix}`}`, { cause: error });
    const again = retry === undefined ? {} : { retry: () => (failure = undefined, stopRetrying(), retry().catch(report)) };
    toastFailure({ id: installId, message: reason, ...fix === undefined ? {} : { description: fix }, ...error === undefined ? {} : { error }, ...again, isCritical: true });
    watchRecord();
  };
  const notSetUp = () => {
    const why = failure === undefined ? "" : messageOf(failure);
    const own = `${definition.name}: `;
    return why === "" ? `${definition.name} is not set up.` : `${definition.name} is not set up: ${why.startsWith(own) ? why.slice(own.length) : why}`;
  };
  const installAgain = () => install();
  const updateAgain = () => claude().store.delete(cmodUpdatedKey).then(installAgain);
  let retrying;
  const retryLater = (next) => {
    const seconds = installRetrySeconds[Math.min(next.tries, installRetrySeconds.length - 1)];
    retrying?.timer.cancel();
    retrying = { ...next, tries: next.tries + 1, timer: claude().clock.after(seconds * 1000, () => void retryInBackground().catch(report)) };
    fail(next.reason, `Trying again in ${seconds} s.`, installAgain);
  };
  const stopRetrying = () => {
    retrying?.timer.cancel();
    retrying = undefined;
  };
  const failInstall = (reason, when) => {
    if (when === undefined) {
      stopRetrying();
      return fail(reason, undefined, installAgain);
    }
    retryLater({ when, tries: retrying?.when === when ? retrying.tries : 0, reason });
  };
  const retryInBackground = async () => {
    if (phase !== "failed" || retrying === undefined)
      return;
    if (await recover()) {
      stopRetrying();
      return whenActive();
    }
    await install(true);
    await whenActive();
  };
  const finish = async () => {
    await programs?.refresh();
    phase = "ready";
    activation ??= new Promise((resolve) => claude().clock.after(0, () => resolve(activate().catch(report))));
    settleInstall();
    claude().ui.invalidate("ui.render");
  };
  const recordThroughCmod = async () => {
    if (plugin === undefined || await newestCmodVersion(claude()) === undefined)
      return;
    let failed;
    const { code, lastError } = await readLines(claude().process.spawn({ argv: ["cmod", "setup", plugin.root, "--events"], env: { CLAUDE_CODE_SESSION_ID: await claude().session.id() } }), (text) => {
      const event = parseEvent(text);
      if (event.type === "done")
        shouldRecord = false;
      if (event.type === "failed")
        failed = event.message;
    });
    if (!shouldRecord) {
      runtime?.toaster.toast.dismiss(recordId);
      return programs?.refresh();
    }
    if (failed !== undefined)
      return void toastFailure({ id: recordId, message: failed, retry: record, isCritical: true });
    throw new Error(`cmod setup ${formatExit(code, lastError)}`);
  };
  const isInstalledCopy = async () => {
    await recording;
    if (plugin === undefined || plugin.name === cmodPluginName)
      return true;
    const recorded = await readRecord((path) => claude().fs.read(path).catch(ifMissing(undefined)), plugin.store, plugin.name);
    return recorded === undefined || recorded.root === plugin.root;
  };
  const record = () => {
    recording ??= recordThroughCmod().catch((error) => claude().ui.warn("record", `${definition.name} has no cmod record yet: ${messageOf(error)}`)).finally(() => {
      recording = undefined;
    });
  };
  const saveOption = async (key, text) => {
    const option = definition.options?.[key];
    if (option === undefined || plugin === undefined)
      return `${definition.name} has no option ${key}.`;
    const value = option.type === "number" ? Number(text) : option.type === "toggle" ? text.trim() === "true" : option.type === "list" ? text.split(",").map((item) => item.trim()).filter((item) => item !== "") : text;
    const misfit = option.type === "toggle" && !["true", "false"].includes(text.trim()) ? "takes true or false" : fitsOption(option, value);
    if (misfit !== undefined)
      return `${option.title} ${misfit}.`;
    const saved = await claude().process.run(["cmod", "options", "set", plugin.name, key, Array.isArray(value) ? value.join(",") : String(value)]);
    return saved.exitCode === 0 ? undefined : cmodError(saved.stderr, "options") || `cmod options set ${formatExit(saved.exitCode, "")}.`;
  };
  const askOptions = async (missing) => {
    if (!asksPerson || plugin === undefined || (await claude().session.surfaces()).length === 0)
      return false;
    const declared = definition.options ?? {};
    const asked = missing.keys.flatMap((key) => {
      const option = declared[key];
      return option === undefined ? [] : [[key, option]];
    });
    if (!await installer.options(asked, saveOption))
      return false;
    const prefix = `${plugin.name}.`;
    const rows = await claude().config.list();
    pluginOptions = { ...pluginOptions, ...Object.fromEntries(rows.filter((row) => row.key.startsWith(prefix)).map((row) => [row.key.slice(prefix.length), row.value])) };
    return true;
  };
  const isStepDone = async (active, step) => {
    try {
      return await step.isDone(active);
    } catch (error) {
      toastFailure({ id: `step:${step.title}`, message: `The ${step.title} step's isDone failed`, error });
      return;
    }
  };
  const pendingSteps = async (active) => {
    const pending = [];
    for (const step of definition.installer ?? [])
      if (await isStepDone(active, step) !== true)
        pending.push(step.title);
    return pending;
  };
  const runSteps = async (active) => {
    const steps = asksPerson ? definition.installer ?? [] : [];
    try {
      for (const [index, step] of steps.entries()) {
        const isDone = await isStepDone(active, step);
        if (isDone === undefined)
          break;
        if (isDone)
          continue;
        const isAnswered = (await claude().session.surfaces()).length > 0 && await installer.step(active, step, index + 1, steps.length);
        if (!isAnswered) {
          runtime?.toaster.toast.warning(steps.length - index === 1 ? "Needs one more step" : `Needs ${steps.length - index} more steps`, {
            id: "cmod:steps",
            description: `Starting with ${step.title}.`,
            duration: Infinity,
            action: { label: "Finish", onClick: () => runSteps(active) }
          });
          break;
        }
      }
    } finally {
      await installer.close();
    }
  };
  const activate = async () => {
    if (runtime === undefined || plugin === undefined)
      return;
    const activeRouter = createRouter();
    startingRouter = activeRouter;
    const active = await createMod(definition, { ...runtime, router: activeRouter, dataFolder: dataFolder(plugin.store, plugin.name), store: plugin.store, permissionRoutes, options: pluginOptions, nextDraw, installer, serveCmodPlugin, isInstalledCopy }).catch(async (error) => {
      if (error instanceof MissingOptions && await askOptions(error))
        return;
      await installer.close();
      fail(messageOf(error), error instanceof MissingOptions ? `Retry asks for ${error.keys.length === 1 ? "it" : "them"}.` : undefined, begin, error);
      throw error;
    }).finally(() => {
      startingRouter = undefined;
    });
    if (active === undefined)
      return activate();
    const { added } = active;
    mod = active.mod;
    imports = active.imports;
    raise = active.raise;
    settingsLoaded = active.settingsLoaded;
    told = active.area.told;
    markdownIn = active.area.markdownIn;
    router = activeRouter;
    phase = "active";
    stopWatchingRecord();
    const held = [...heldListens.values()];
    heldListens.clear();
    for (const call of held) {
      const failed = (error) => void toastFailure({ id: `listens:${String(call.caller)}`, message: `${String(call.caller)} hears nothing from this session`, error });
      activeRouter.dispatch("cmod.call", call, async () => ({ deny: noMethod(definition.name, call.method) })).then((answer) => ("deny" in answer) ? failed(new Error(answer.deny)) : undefined, failed);
    }
    const { claude: engine } = runtime;
    active.area.drawsOnScreen().then((isDrawing) => void (isDrawing && engine.ui.invalidate("ui.render")), report);
    runSteps(active.mod).catch((error) => toastFailure({ id: "cmod:steps", message: "Its installer stopped", error, isCritical: true }));
    const missed = missedSessionStart;
    missedSessionStart = undefined;
    if (missed !== undefined)
      replaySessionStart(missed);
    announce(runtime, plugin, added).catch((error) => toastFailure({ id: installId, message: "Could not say what it installed", error }));
  };
  const announce = async ({ claude: engine, toaster }, installed, added) => {
    if (await engine.store.get(announcedKey) !== undefined)
      return toaster.toast.dismiss(installId);
    await engine.store.set(announcedKey, { version: installed.version ?? "" });
    const { message, ...options } = await announcementOf(engine, installed, added, openSettings);
    toaster.toast.success(message, { id: installId, duration: announcementMs, ...options });
  };
  const replaySessionStart = async (e) => {
    hasHeardSessionStart = true;
    const answer = await router.dispatch("classic.SessionStart", e, async () => ({})).catch((error) => {
      toastFailure({ id: "classic.SessionStart", message: "The SessionStart hook failed", error });
      return {};
    });
    const { additionalContext, ...unread } = answer;
    for (const text of additionalContext ?? []) {
      const added = await claude().session.append({ message: { type: "user", content: [{ type: "text", text }] } });
      if (added.deny !== undefined)
        claude().ui.warn("session-start:note", `${definition.name}: Claude Code refused its SessionStart note: ${added.deny}`);
    }
    if (Object.keys(unread).length > 0) {
      claude().ui.warn("session-start:late", `${definition.name} started after Claude Code's SessionStart, so Claude Code did not read ${Object.keys(unread).join(", ")} from its SessionStart hooks.`);
    }
  };
  const install = async (isQuiet = false) => {
    if (plugin === undefined)
      return;
    phase = "installing";
    if (plugin.name === cmodPluginName) {
      download(plugin.root);
      return finish();
    }
    const found = await newestCmodVersion(claude());
    if (!fits(found))
      return waitForcmod(found);
    if (!isQuiet)
      installing();
    let outcome;
    let retries;
    const { code, lastError } = await readLines(claude().process.spawn({ argv: ["cmod", "setup", plugin.root, "--events"], env: { CLAUDE_CODE_SESSION_ID: await claude().session.id() } }), (text) => {
      const event = parseEvent(text);
      if (event.type === "progress" && !isQuiet)
        installing(progressOf(event));
      if (event.type === "retries")
        retries = event.when;
      if (event.type === "done" || event.type === "failed")
        outcome = event;
    });
    if (outcome?.type === "done") {
      stopRetrying();
      return finish();
    }
    return failInstall(outcome?.type === "failed" ? outcome.message : `cmod setup ${formatExit(code, lastError)}`, retries);
  };
  const fits = (found) => found !== undefined && isAtLeast(found, oldestCmodVersion);
  const waitForcmod = (found) => {
    phase = "waiting";
    installing("Waiting for cmod");
    let latest = found;
    let check;
    const stop = () => {
      timer.cancel();
      longWait.cancel();
    };
    const poll = (ms) => claude().clock.every(ms, () => {
      check ??= newestCmodVersion(claude()).then((version) => {
        check = undefined;
        latest = version;
        if (!fits(version))
          return;
        stop();
        return install();
      }).catch((error) => {
        stop();
        report(error);
      });
    });
    let timer = poll(cmodCheckMs);
    const longWait = claude().clock.after(cmodWaitMs, () => {
      timer.cancel();
      timer = poll(cmodSlowCheckMs);
      if (latest === undefined)
        return installing("Still waiting for cmod to download cmod. See cmod's own line.");
      const found = latest;
      const tried = `${found} to ${oldestCmodVersion}`;
      return claude().store.get(cmodUpdatedKey).then(async (updated) => {
        const held = await heldCmodVersion(claude());
        if (held !== undefined) {
          stop();
          return fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and this computer holds cmod ${held} until cmod update cmod.`, undefined, installAgain);
        }
        if (updated === tried) {
          stop();
          return fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and the newest cmod is ${found}.`, undefined, updateAgain);
        }
        await claude().store.set(cmodUpdatedKey, tried);
        installing(`${definition.name} needs cmod ${oldestCmodVersion} or later, and this computer has cmod ${found}, so cmod is updating itself.`);
        const { code, lastError } = await readLines(claude().process.spawn({ argv: ["cmod", "update", "cmod"] }), () => {
          return;
        });
        if (code === 0)
          return;
        stop();
        fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and updating cmod ${found} ${formatExit(code, lastError)}`, undefined, updateAgain);
      }).catch(report);
    });
  };
  const download = (root) => {
    const downloading = (description) => runtime?.toaster.toast.loading("Downloading the cmod program", { id: downloadId, ...description === undefined ? {} : { description } });
    downloading();
    const downloaded = readLines(claude().process.spawn({ argv: ["sh", "-c", "./setup/bootstrap.sh"], cwd: root }), (text) => {
      const event = parseEvent(text);
      if (event.type === "progress")
        downloading(progressOf(event));
    }).then(({ code, lastError }) => {
      if (code !== 0)
        throw new Error(`bootstrap ${formatExit(code, lastError)}`);
    });
    programs?.waitFor(downloaded);
    downloaded.then(() => runtime?.toaster.toast.dismiss(downloadId), (error) => toastFailure({ id: downloadId, message: messageOf(error), retry: async () => download(root), isCritical: true }));
  };
  const begin = async () => {
    if (readStarted === undefined)
      return;
    const started = await readStarted(claude());
    plugin = started;
    recordMs = await stampOf(recordPath(started.store, started.name));
    if (started.isInstalled) {
      shouldRecord = started.shouldRecord;
      if (shouldRecord)
        record();
      activation = undefined;
      return activate();
    }
    if (started.version === undefined)
      return fail("no version to install", 'Its author adds "version" to .claude-plugin/plugin.json.');
    install().catch(report);
  };
  const report = (error) => {
    failure = error;
    if (phase !== "failed")
      fail(messageOf(error), undefined, begin, error);
  };
  const stampOf = async (path) => {
    const stat = await claude().fs.stat(path).catch(ifMissing(undefined));
    return stat?.kind === "file" ? stat.mtimeMs : 0;
  };
  let recordMs = 0;
  let readStarted;
  const isNewlyInstalled = async () => {
    if (plugin === undefined || readStarted === undefined)
      return false;
    const modifiedMs = await stampOf(recordPath(plugin.store, plugin.name));
    if (modifiedMs === recordMs)
      return false;
    recordMs = modifiedMs;
    const current = await readStarted(claude());
    if (!current.isInstalled)
      return false;
    plugin = current;
    return true;
  };
  const recover = async () => {
    if (phase !== "failed" || !await isNewlyInstalled())
      return false;
    failure = undefined;
    activation = undefined;
    await finish();
    return true;
  };
  let recordCheck;
  let checking;
  let startingSession;
  const watchRecord = () => {
    recordCheck ??= claude().clock.every(recordCheckMs, () => {
      checking ??= recover().then(() => {
        return;
      }).catch((error) => claude().ui.warn("record:watch", `${definition.name} could not read whether another cmod installed it: ${messageOf(error)}`)).finally(() => {
        checking = undefined;
      });
    });
  };
  const stopWatchingRecord = () => {
    recordCheck?.cancel();
    recordCheck = undefined;
  };
  const whenActive = async () => {
    if (phase === "ready")
      activation ??= activate().catch(report);
    if (activation !== undefined && phase !== "active")
      await activation;
  };
  const held = (work, signal) => runtime === undefined ? work.then(() => false) : new Promise((resolve) => {
    const limit = claude().clock.after(startHoldMs, () => resolve(true));
    if (signal?.aborted === true)
      resolve(false);
    signal?.addEventListener("abort", () => resolve(false), { once: true });
    work.then(() => {
      limit.cancel();
      resolve(false);
    });
  });
  const hasRuntime = () => runtime !== undefined;
  const startWith = async (claudeCalls, read) => {
    const open = (href, press) => void openLink(claudeCalls, href, press.surface).then((done) => done === "copied" && runtime?.toaster.toast.success("Copied the link", { description: "Paste it in your browser." }), (error) => toastFailure({ id: "open-link", message: "Could not open the link", error, isCritical: true }));
    const drawnFacts = followDrawnIn(claudeCalls, definition.name);
    const redraw = createRedraw(claudeCalls, (error) => claudeCalls.ui.warn("redraw", `${definition.name} could not redraw: ${messageOf(error)}`));
    const naming = {
      ...claudeCalls,
      ui: {
        ...claudeCalls.ui,
        invalidate: (event, loop) => event === "ui.render" ? redraw() : claudeCalls.ui.invalidate(event, loop),
        warn: (id, text) => runtime === undefined ? claudeCalls.ui.warn(id, text) : runtime.toaster.warn(id, text),
        resolve: (e) => {
          drawnFacts.drawn();
          return forClaudeCode(claudeCalls.ui.resolve(e), e.surface, open, drawnFacts.facts());
        }
      },
      session: { ...claudeCalls.session, id: async () => startingSession ?? claudeCalls.session.id() }
    };
    programs = locatingPrograms(naming);
    const callingCmod = {
      ...naming,
      cmod: {
        async call(input) {
          if (input.to === definition.name)
            await holdUntilStarted();
          return answeringOwnCalls(claudeCalls, router).cmod.call(input);
        }
      }
    };
    runtime = { claude: programs.claude, toaster: createToaster({ ...callingCmod, ui: { ...callingCmod.ui, invalidate: redraw.now } }, definition.name, () => plugin?.version), redraw, drawnIn: drawnFacts.facts };
    readStarted = read;
    drawCount = await claudeCalls.clock.now() * drawsPerMs;
    await Promise.all([drawnFacts.read(), programs.refresh().then(() => begin().catch(report))]);
  };
  const holdUntilStarted = (signal) => held(startSettled.then(whenActive), signal);
  const holdUntilInstalled = (signal) => held(startSettled.then(whenInstalled).then(whenActive), signal);
  const holdUntilActive = (signal) => {
    const activating = whenActive();
    return activation !== undefined && phase !== "active" ? held(activating, signal) : activating.then(() => false);
  };
  const routed = async (event, e, next, signal) => {
    if (imports !== undefined)
      bind(imports);
    const asked = e;
    if (event === "cmod.call" && asked.to === definition.name && asked.caller === cmodPluginName) {
      if (asked.method === partMethods.shown) {
        installer.hear(asked.input);
        runtime?.redraw.tell(paceOf(asked.input));
      }
      const answered = installer.answer(asked.method, asked.input);
      if (answered !== undefined)
        return await answered.catch((error) => ({ deny: `${definition.name}: ${messageOf(error)}` }));
      if (asked.method === partMethods.shown && phase !== "active")
        return { value: null };
    }
    if (event === "classic.SessionStart") {
      missedSessionStart = undefined;
      hasHeardSessionStart = true;
    }
    if (event === "classic.SessionStart" && runtime === undefined) {
      missedSessionStart = e;
      return next(e);
    }
    if (shouldRecord && event === "classic.UserPromptSubmit")
      record();
    if (event === "classic.UserPromptSubmit" || event === "classic.SessionStart")
      await recover().catch((error) => claude().ui.warn("recover", `${definition.name} stays stopped: ${messageOf(error)}`));
    const tool = e.tool;
    const isCallToThisMod = event === "cmod.call" && e.to === definition.name || event === "tool.call" && typeof tool === "string" && tool.startsWith(`mcp__${definition.name}__`);
    if (event === "ui.press" || isCallToThisMod && asked.method === partMethods.press)
      runtime?.redraw.touch();
    if (event === "cmod.call" && !isCallToThisMod)
      return next(e);
    const isListen = isCallToThisMod && event === "cmod.call" && listenMethods.includes(asked.method);
    if (isListen && phase !== "active") {
      heldListens.set(`${asked.caller}
${asked.method}
${String(asked.input.session)}`, asked);
      startSettled.then(whenInstalled).then(whenActive);
      return { value: null };
    }
    const waitsForInstall = isCallToThisMod && !(event === "cmod.call" && answeredAtOnce.includes(asked.method));
    const isLate = await (waitsForInstall ? holdUntilInstalled(signal) : event === "classic.SessionStart" || event === "session.append" || isCallToThisMod ? holdUntilStarted(signal) : holdUntilActive(signal));
    if (event === "classic.SessionStart" && phase !== "active") {
      missedSessionStart = e;
      return next(e);
    }
    if (isCallToThisMod && phase !== "active")
      return { deny: phase === "failed" ? notSetUp() : stillInstalling(definition.name) };
    if (isLate && phase !== "active")
      return (startingRouter ?? router).dispatchFailure(event, e, new Error(`it was still starting after ${startHoldMs / 1000} s`), next, false);
    const call = e;
    if (event === "cmod.call" && call.to === definition.name && mod !== undefined) {
      if (call.method === pendingStepsMethod)
        return { value: await pendingSteps(mod) };
      if (call.method === hookTimesMethod)
        return { value: hookTimes() };
      if (call.method === finishStepsMethod) {
        const active = mod;
        const opened = await installer.collect(() => Promise.race([runSteps(active).catch((error) => void toastFailure({ id: "cmod:steps", message: "Could not finish the setup", error, isCritical: true })), installer.shown()]));
        return { value: opened };
      }
    }
    if (event === "classic.UserPromptSubmit" && phase === "active" && !hasHeardSessionStart) {
      const { session_id, transcript_path, cwd } = e;
      if (session_id === await claude().session.id())
        await replaySessionStart({ session_id, transcript_path, cwd, hook_event_name: "SessionStart", source: "resume" });
    }
    const dispatched = () => router.dispatch(event, e, next, signal);
    const render = e;
    const hook = event === "cmod.call" ? `cmod.call ${call.method}` : event === "ui.render" ? `ui.render ${render.component}` : event;
    const answer = runtime === undefined ? dispatched() : heldFor(runtime.claude.ui, definition.name, hook, dispatched);
    if (event !== "ui.render" || render.component !== "AbovePrompt" || runtime === undefined)
      return answer;
    const table = runtime.claude.ui.resolve(render);
    return runtime.toaster.draw(await answer, table, render.props, render.requestId, markdownIn?.(table, styledAt(render, render.props.bodyColumns)));
  };
  return {
    get phase() {
      return phase;
    },
    get mod() {
      return mod;
    },
    get failure() {
      return failure;
    },
    get toasts() {
      return runtime?.toaster.shown ?? [];
    },
    async raise(method, payload) {
      if (raise === undefined || imports === undefined)
        throw new Error(`${definition.name} has not started, so ${method} has no listener yet.`);
      bind(imports);
      return raise(method, payload, unaborted);
    },
    async settingsLoaded() {
      await settingsLoaded?.();
    },
    async told() {
      await told?.();
    },
    touch() {
      runtime?.redraw.touch();
      if (mod !== undefined)
        engineOf(mod).parts?.touch();
    },
    async start(claudeCalls, read) {
      if (runtime !== undefined)
        return;
      try {
        await startWith(claudeCalls, read);
      } catch (error) {
        if (!hasRuntime()) {
          phase = "failed";
          failure ??= new Error(`${definition.name}: did not start: ${messageOf(error)}`, { cause: error });
        }
        throw error;
      } finally {
        settleStart();
      }
    },
    async route(event, e, next, signal) {
      if (event !== "classic.SessionStart")
        return settledAfterAbort(routed(event, e, next, signal), signal);
      const started = e.session_id;
      startingSession = started;
      try {
        return await settledAfterAbort(routed(event, e, next, signal), signal);
      } finally {
        if (startingSession === started)
          startingSession = undefined;
      }
    },
    async caught(event, e, next, { error: { kind, message }, called }) {
      const call = e;
      const isAsk = event === "cmod.call" && call.to === definition.name && beforeAskOf(call) !== undefined;
      const reasons = { timeout: overranHook, throw: message ?? "it threw" };
      const reason = reasons[kind];
      if (reason === undefined)
        return isAsk ? { value: null } : next(e);
      const error = new Error(reason);
      const failedBeneath = called && kind === "throw" ? await next(e).then(() => {
        return;
      }, messageOf) : undefined;
      if (failedBeneath === undefined || failedBeneath !== message)
        toastFailure({ id: `stopped:${event}`, message: `Claude Code stopped its ${event.replace(/^classic\./, "")} hook`, error });
      return (startingRouter ?? router).dispatchFailure(event, e, error, next, called);
    }
  };
}
function afterPress(claude, leavePress) {
  if (claude.plugin.name === cmodPluginName)
    return claude;
  const call = async (input) => {
    if (input.to === cmodPluginName)
      await leavePress();
    return claude.cmod.call(input);
  };
  return { ...claude, cmod: { call } };
}
async function createMod(definition, runtime) {
  const { router, toaster } = runtime;
  const report = (failure) => void toaster.fail(failure);
  let leavePress = async () => {};
  const claude = afterPress(timingCalls(answeringOwnCalls(withBareRefusals(runtime.claude), router)), () => leavePress());
  const added = [];
  const announce = (feature) => {
    added.push(feature);
  };
  const [session, root, startCwd, home, configHome, cacheHome] = await Promise.all([claude.session.id().then(SessionId.parse), claude.session.root(), claude.session.cwd(), claude.env.home(), claude.env.configHome(), claude.env.cacheHome()]);
  const configRoot = configHome ?? (home === undefined ? undefined : `${home}/.claude`);
  const places = { home, configRoot, projectRoot: () => modState.root };
  let cwd = startCwd;
  let loadedCwd = startCwd;
  let staleCwd;
  let forkedFrom;
  let parentAsked;
  let hasEarlierPrompts = true;
  let agentType;
  let parts;
  const borrowed = (styler, cached, input, scope) => {
    const name = `The markdown style of ${styler}`;
    parts?.fill(styler, cached, input, name)?.then(() => claude.ui.invalidate("ui.render"));
    const drawn = parts?.element(styler, cached, `${styler}/markdown:${scope}:`, name, `markdown:${styler}`);
    if (drawn !== undefined)
      return drawn ?? undefined;
    return parts?.emptyReason(styler, cached).kind === "waiting" ? Box({}) : undefined;
  };
  const linker = async () => {
    const [found] = await provided.providers(devicesInterface);
    if (found === undefined)
      throw new Error(`No mod provides ${devicesInterface}, so cmod reaches no other device. anyhost links your devices.`);
    return found;
  };
  const provided = createProviders({
    name: definition.name,
    call: (to, method, input) => new Promise((resolve) => claude.clock.after(0, () => resolve(claude.cmod.call({ to, method, input })))),
    changed: () => area.relisted(),
    after: (ms, run) => claude.clock.after(ms, run),
    report: (error) => report({ id: "interfaces", message: "A provider listener failed", error }),
    held: (label, run) => heldFor(claude.ui, definition.name, label, run),
    sessionOf: (id) => client.sessions.get(id)
  });
  const area = createUi({ name: definition.name, claude, router, report, announce, mod: () => mod, borrowed, nextDraw: runtime.nextDraw, provided: () => provided.provided(), drawnIn: runtime.drawnIn, rest: runtime.redraw });
  leavePress = area.leavePress;
  const files = createModFiles({ name: definition.name, served: () => provided.serveProvider(filesInterface), places, report });
  const askParent = async () => {
    if (definition.name === cmodPluginName)
      return;
    const givesUpAt = await claude.clock.now() + parentAskMs;
    for (;; ) {
      try {
        const parent = await claude.cmod.call({ to: cmodPluginName, method: "forkParent", input: null });
        return SessionId.is(parent) ? parent : undefined;
      } catch (error) {
        if (isStillInstalling(cmodPluginName, error) && await claude.clock.now() < givesUpAt) {
          await new Promise((resolve) => claude.clock.after(parentRetryMs, resolve));
          continue;
        }
        claude.ui.warn("fork:values", `${definition.name} starts without the session values of the conversation it was forked from: ${messageOf(error)}`);
        return;
      }
    }
  };
  const forkParent = () => parentAsked ??= askParent().then((parent) => {
    forkedFrom = parent;
    return parent;
  });
  const stateChanged = (key) => {
    area.changed(key);
    runtime.installer.changed();
  };
  const modState = createState({ name: definition.name, initial: definition.state ?? {}, session, root, claude, report, changed: stateChanged, forkParent, data: runtime.dataFolder, runningSessions: async () => (await client.sessions.list({ running: true })).map(({ id }) => String(id)) });
  const modOptions = createOptions({ name: definition.name, declared: definition.options ?? {}, fromClaude: runtime.options, claude, report, changed: modState.changed });
  const hookOn = (hook, listener, failed) => router.add(`classic.${hook}`, classicHook(hook, listener, report), failed === undefined ? undefined : classicFailure(failed));
  const expand = (path) => homePrefix.test(path) ? resolvedPath(path, places) : path;
  const settingsFile = (source) => ({
    read: () => claude.settings.read({ source }),
    async update(values) {
      await claude.cmod.call({ to: cmodPluginName, method: "updateSettings", input: { mod: definition.name, source, project: modState.root, values } });
    }
  });
  const client = createSessionsClient({
    name: definition.name,
    claude,
    report: (id, message, error) => report({ id, message, error }),
    hearChanges: (session, provider, heard) => provided.serveProvider(sessionsInterface, provider).onChange({ session }, heard),
    hookOn: (hook, listener, failed) => hookOn(hook, listener, failed),
    routeOn: (event, hook, failed) => router.add(event, hook, failed),
    permissionRoutes: runtime.permissionRoutes,
    pace: runtime.redraw
  });
  let followed;
  const watches = createWatches(() => provided.serveProvider(filesInterface), report);
  const listing = createListing({
    claude,
    agents: () => provided.serveProvider(agentsInterface),
    files,
    places,
    watches,
    run: (listener) => {
      bind(imports);
      return listener();
    },
    report
  });
  router.add("tool.list", (e, next) => {
    listing.changed();
    return next(e);
  });
  const followFolders = (project, folder) => {
    if (followed === undefined)
      return;
    followed = { ...followed, project, cwd: folder };
    client.follow(followed);
  };
  let device;
  const settingsChangeOf = ({ source, file_path }) => ({ source: source.replace("_settings", ""), ...file_path === undefined ? {} : { path: file_path } });
  const matchedListener = (matcherOrListener, maybeListener) => (change) => (maybeListener === undefined || matches(change, matcherOrListener)) && (maybeListener ?? matcherOrListener)(change);
  const settingsListeners = new Set;
  const loadingSettings = [];
  const settingsLoaded = async () => {
    if (loadingSettings.length === 0)
      return;
    bind(imports);
    await Promise.all(loadingSettings.splice(0).flatMap((change) => [...settingsListeners].map(async (listener) => {
      try {
        await listener(change);
      } catch (error) {
        report({ id: "settings:onChange", message: "The settings.onChange listener failed", error });
      }
    })));
  };
  router.add("classic.ConfigChange", async (e, next) => {
    const below = await next(e);
    if (below.block === undefined && settingsListeners.size > 0) {
      loadingSettings.push(settingsChangeOf(e));
      claude.clock.after(settingsLoadMs, () => void settingsLoaded());
    }
    return below;
  });
  const servedTelemetry = () => provided.serveProvider(telemetryInterface);
  const imports = {
    sessions: client.sessions,
    commands: {
      list: () => commandsOf(claude),
      run: async (command, args) => {
        const { text, context } = await claude.command.run({ command, ...args === undefined ? {} : { args } });
        return { ...text === undefined ? {} : { text }, ...context === undefined || context.length === 0 ? {} : { note: context.join(`
`) } };
      },
      beforeRun: (...args) => client.listen("beforeRun", args),
      onRun: (...args) => client.listen("onRun", args)
    },
    tools: listing.tools,
    agents: listing.agents,
    roles: listing.roles,
    skills: listing.skills,
    hooks: listing.hooks,
    instructions: listing.instructions,
    config: {
      list: async () => (await claude.config.list()).map(({ key, label, description, kind, value, options, provider, isLocked }) => ({
        key,
        label,
        kind,
        value,
        isLocked,
        ...description === undefined ? {} : { description },
        ...options === undefined ? {} : { options },
        ...provider.plugin === "engine" ? {} : { plugin: provider.plugin }
      }))
    },
    settings: {
      user: settingsFile("user"),
      project: settingsFile("project"),
      local: settingsFile("local"),
      beforeChange: (matcherOrListener, maybeListener) => {
        const listener = matchedListener(matcherOrListener, maybeListener);
        return hookOn("ConfigChange", async (input) => {
          const refuse = (await listener(settingsChangeOf(input)))?.refuse;
          return typeof refuse === "string" ? { block: refuse } : undefined;
        });
      },
      onChange: (matcherOrListener, maybeListener) => {
        const listener = matchedListener(matcherOrListener, maybeListener);
        settingsListeners.add(listener);
        return { remove: () => void settingsListeners.delete(listener) };
      }
    },
    model: { complete: (completion, options) => claude.model.complete(completion, options) },
    fs: {
      read: (path) => claude.fs.read(expand(path)),
      write: (path, text) => claude.fs.write(expand(path), text),
      exists: (path) => claude.fs.exists(expand(path)),
      find: (glob) => files.find(glob),
      list: async (path) => (await claude.fs.list(path === undefined ? undefined : expand(path))).map(({ name, kind, size, mtimeMs, isLink }) => ({ name, isFile: kind === "file", isFolder: kind === "dir", isLink, size, modifiedAt: mtimeMs })),
      async stat(path, options) {
        const { kind, size, mtimeMs, isLink, realPath } = await claude.fs.stat(expand(path), options);
        return { isFile: kind === "file", isFolder: kind === "dir", isLink, size, modifiedAt: mtimeMs, ...realPath === undefined ? {} : { realPath } };
      },
      onChange: ({ path }, listener) => watches.add([path].flat().map((each) => resolvedPath(each, places)), (change) => {
        bind(imports);
        return listener(change);
      })
    },
    metadata: {
      read: (path) => files.read(path),
      update: (path, change) => files.update(path, change)
    },
    process: {
      run: (argv, init) => claude.process.run(argv, init),
      spawn: (argv, init) => claude.process.spawn({ ...init, argv })
    },
    http: { fetch: (url, init) => claude.http.fetch(url, init) },
    device: {
      read: () => device ??= claude.device.read().catch((error) => {
        device = undefined;
        throw error;
      }),
      list: async () => (await (await linker()).devices()).map(({ isReachable, address: _address, ...each }) => ({ device: { ...each, id: DeviceId.parse(each.id) }, isReachable })),
      add: async (target) => {
        const added = await (await linker()).add({ ...target });
        return { ...added, id: DeviceId.parse(added.id) };
      },
      remove: async (each) => {
        await (await linker()).remove({ id: each.id, name: each.name });
      }
    },
    clipboard: {
      async write(text) {
        await toaster.copy(text);
      }
    },
    telemetry: {
      query: async (filter, options) => {
        const page = await servedTelemetry().query({ ...filter.since === undefined ? {} : { since: filter.since }, ...filter.name === undefined ? {} : { name: filter.name }, ...filter.limit === undefined ? {} : { limit: filter.limit }, ...filter.sessions === undefined ? {} : { sessions: [...filter.sessions] }, ...filter.roles === undefined ? {} : { roles: [...filter.roles] }, ...filter.attributes === undefined ? {} : { attributes: { ...filter.attributes } } }, options);
        return { spans: page.spans.map((span) => ({ ...span, session: span.session === null ? null : SessionId.parse(span.session), device: { id: DeviceId.parse(span.device.id), name: span.device.name } })), unreached: page.unreached.map((device) => ({ id: DeviceId.parse(device.id), name: device.name })) };
      },
      sum: async ({ sessions, roles, ...filter }, { by, on }) => {
        const page = await servedTelemetry().sum({ ...filter, ...sessions === undefined ? {} : { sessions: [...sessions] }, ...roles === undefined ? {} : { roles: [...roles] } }, { by: [...by], ...on === undefined ? {} : { on } });
        return { rows: page.rows, unreached: page.unreached.map((device) => ({ id: DeviceId.parse(device.id), name: device.name })) };
      },
      onChange: (listener) => servedTelemetry().onChange(({ session }) => {
        bind(imports);
        return listener({ session: SessionId.parse(session) });
      })
    },
    artifacts: createModArtifacts({ served: () => provided.serveProvider(boardInterface), session: () => claude.session.id(), isPersonActing: () => area.isPersonActing() }),
    board: createModBoard({ served: () => provided.serveProvider(boardInterface), session: () => claude.session.id(), isPersonActing: () => area.isPersonActing() }),
    mods: {
      isLoaded: async (name) => await claude.cmod.call({ to: cmodPluginName, method: loadedMethod, input: { name } }) === true
    },
    provide: (name, methods) => provided.provide(name, methods),
    providers: (name) => provided.providers(name)
  };
  const timer = (ms, subject, repeats, listener) => {
    let isFiring = false;
    let isRunning = true;
    let firedAt = 0;
    let isStallTold = false;
    const tellStall = async () => {
      const ranMs = await claude.clock.now() - firedAt;
      if (isStallTold || ranMs < Math.max(checked * stallTicks, stallMs))
        return;
      isStallTold = true;
      claude.ui.warn(`${subject}:${ms}:stalled`, `${definition.name}: one run of its ${subject} ${ms} ms timer has gone on for ${Math.round(ranMs / 1000)} s, so the timer skipped every tick since. Give what the listener awaits a deadline.`);
    };
    const fire = () => {
      if (!repeats)
        isRunning = false;
      if (isFiring) {
        tellStall();
        return;
      }
      isFiring = true;
      isStallTold = false;
      return Promise.resolve().then(async () => {
        firedAt = await claude.clock.now();
        bind(imports);
        return listener();
      }).catch((error) => report({ id: `${subject}:${ms}`, message: `The ${subject} ${ms} ms timer failed`, error })).finally(() => {
        isFiring = false;
      });
    };
    const checked = checkedMs(definition.name, `mod.${subject}`, ms);
    const started = !repeats ? claude.clock.after(checked, fire) : checked >= restMs ? runtime.redraw.every(checked, fire) : claude.clock.every(checked, fire);
    return {
      get isRunning() {
        return isRunning;
      },
      stop() {
        isRunning = false;
        started.cancel();
      }
    };
  };
  const hotkeys = await createHotkeys({ name: definition.name, declared: definition.hotkeys ?? {}, configRoot, claude, router, answerInput: area.answerInput, report });
  const secret = async (action, key, value) => {
    const { exitCode, stdout, stderr } = await claude.process.run(["cmod", "secrets", action, definition.name, key], value === undefined ? undefined : { stdin: value });
    if (exitCode !== 0)
      throw new Error(`${definition.name}: mod.secrets.${action}: ${cmodError(stderr, "secrets") || `cmod secrets ${formatExit(exitCode, "")}.`}`);
    return stdout;
  };
  const mod = {
    name: definition.name,
    folder: claude.plugin.root,
    dataFolder: runtime.dataFolder,
    cacheFolder: cacheFolder({ HOME: home, XDG_CACHE_HOME: cacheHome }, claude.plugin.name),
    secrets: {
      get: async (key) => await secret("get", key) || undefined,
      store: async (key, value) => void await secret("store", key, value),
      delete: async (key) => void await secret("delete", key)
    },
    state: modState.state,
    get options() {
      return modOptions.values;
    },
    hotkeys,
    every: (ms, listener) => timer(ms, "every", true, listener),
    after: (ms, listener) => timer(ms, "after", false, listener),
    use: (job) => job({ mod, announce, reserveName }),
    log: (text, options) => {
      if (options?.level === "error")
        report({ id: `log:${text}`, message: text });
      else if (options?.level === "warning")
        claude.ui.warn(`log:${text}`, `${definition.name}: ${text}`);
      else
        claude.ui.log(`${definition.name}: ${text}`, { to: options?.to ?? "debug" });
    },
    panes: area.panes,
    views: area.views,
    pages: area.pages,
    resources: area.resources,
    settings: area.settings,
    widgets: area.widgets,
    styles: area.styles,
    toast: toaster.toast,
    ask: (question, options) => claude.ui.ask(question, options),
    dependencies: dependencyCalls(claude, (call, task) => beforeDeadline(claude.clock, callDeadline, call, () => task))
  };
  bind(imports);
  const followSession = async (isAfterCd = false) => {
    try {
      const [nextRoot, reportedCwd] = await Promise.all([claude.session.root(), claude.session.cwd()]);
      const oldCwd = cwd;
      const hasMovedRoot = nextRoot !== modState.root;
      if (isAfterCd && hasMovedRoot && relativePath(nextRoot, reportedCwd) === undefined)
        staleCwd = reportedCwd;
      if (reportedCwd !== staleCwd)
        staleCwd = undefined;
      const nextCwd = staleCwd === undefined ? reportedCwd : nextRoot;
      if (!hasMovedRoot && nextCwd === oldCwd)
        return;
      cwd = nextCwd;
      followFolders(nextRoot, nextCwd);
      await modState.moveTo(nextRoot).catch((error) => {
        if (cwd === nextCwd)
          cwd = loadedCwd;
        followFolders(modState.root, cwd);
        throw error;
      });
      if (hasMovedRoot)
        await modOptions.load(nextRoot);
      loadedCwd = nextCwd;
      if (!hasMovedRoot)
        area.changed();
      if (nextCwd === oldCwd)
        return;
      const moved = { session_id: await claude.session.id(), cwd: nextCwd, hook_event_name: "CwdChanged", old_cwd: oldCwd, new_cwd: nextCwd };
      await router.dispatch("classic.CwdChanged", moved, async () => ({}));
    } catch (error) {
      report({ id: "cmod:follow", message: `Keeps the state of ${modState.root} until the next prompt or folder move`, error });
    }
  };
  const isHeadlessIn = async (id) => followed?.id === id ? followed.isHeadless : !await claude.session.isInteractive();
  const followCurrent = async (id, title) => {
    const [model, usage, isHeadless] = await Promise.all([claude.session.model(), claude.session.usage(), isHeadlessIn(id)]);
    followed = { id, title: title ?? "", project: modState.root, cwd, model, harness: claudeCodeHarness, isHeadless, metadata: {}, startedAt: new Date(usage.startedAt).toISOString(), ...forkedFrom === undefined ? {} : { forkedFrom }, ...agentType === undefined ? {} : { agentType } };
    client.follow(followed);
  };
  const followPrompted = async (id, title) => {
    if (followed?.id !== id)
      return followCurrent(id, title);
    followed = { ...followed, title: title ?? "", project: modState.root, cwd };
    client.follow(followed);
    followCurrent(id, title).catch((error) => report({ id: "cmod:current", message: "Kept the details of the session from before", error }));
  };
  router.add("classic.SessionStart", async (e, next) => {
    agentType = e.agent_id === undefined ? e.agent_type ?? agentType : agentType;
    const previous = followed?.id;
    if (e.source === "fork" && previous !== undefined && previous !== e.session_id)
      forkedFrom = SessionId.parse(previous);
    else if (e.session_id !== previous) {
      forkedFrom = undefined;
      parentAsked = undefined;
    }
    hasEarlierPrompts = e.source !== "startup" && e.source !== "clear";
    await followCurrent(SessionId.parse(e.session_id), e.session_title).catch((error) => report({ id: "cmod:current", message: "Kept the details of the session from before", error }));
    await modState.switchSession(e.session_id, e.source, e.transcript_path).catch((error) => {
      report({ id: "cmod:session", message: `Kept its session values from before the ${e.source}`, error });
    });
    return next(e);
  });
  router.add("classic.SessionEnd", async (e, next) => {
    await modState.end();
    return next(e);
  });
  router.add("classic.UserPromptSubmit", async (e, next) => {
    staleCwd = undefined;
    const [, own] = await Promise.all([followSession(), claude.session.id()]);
    if (e.session_id !== own)
      return next(e);
    const isPerson = e.source === undefined || e.source === "user" || e.source === "sdk";
    await followPrompted(SessionId.parse(e.session_id), e.session_title || (isPerson && !hasEarlierPrompts && client.sessions.current.title === "" ? firstLine(e.prompt) : undefined)).catch((error) => report({ id: "cmod:current", message: "Kept the details of the session from before", error }));
    return next(e);
  });
  for (const event of ["classic.PostToolUse", "classic.PostToolUseFailure"]) {
    router.add(event, async (e, next) => {
      if (shellTools.includes(e.tool_name))
        await followSession();
      return next(e);
    });
  }
  router.add("command.run", async (e, next) => {
    const answer = await next(e);
    if (e.command === "cd") {
      await followSession(true);
      conversations?.moved();
    }
    return answer;
  });
  router.add("skill.prompt", userSkillHook(claude));
  router.add("ui.press", (e, next) => area.asked(() => next(e)));
  let api = {};
  let servedParts;
  const reportPart = (id, message, error) => report({ id, message, error });
  const tellRefusedPress = (to, error) => {
    if (messageOf(error).includes(stalePress))
      toaster.toast.warning(`The ${to} button was from an older drawing, so nothing ran`, { id: `press:${to}`, description: "Press the button it shows now." });
    else
      report({ id: `press:${to}`, message: `${to} did not take the press`, error, isCritical: true });
  };
  const pressElsewhere = (to, input) => void claude.cmod.call({ to, method: partMethods.press, input }).catch((error) => {
    parts?.forget(to);
    claude.ui.invalidate("ui.render");
    tellRefusedPress(to, error);
  });
  parts = drawnParts({ claude, report: reportPart, press: (to, input) => servedParts === undefined ? pressElsewhere(to, input) : servedParts.press(to, input) });
  const served = runtime.serveCmodPlugin?.({ claude, router, store: runtime.store, project: () => modState.root, report: reportPart, clear: (id) => toaster.toast.dismiss(id), tellRefusedPress, parts, markdownIn: area.markdownIn, markdownDrawing: area.markdownDrawing, rowDrawing: area.rowDrawing, tellStylers: area.restyled, redraw: runtime.redraw });
  const conversations = served?.conversations;
  const widgets = served?.widgets;
  servedParts = served?.parts;
  const tellColor = (to, told) => {
    if (told.session === "" || to === cmodPluginName)
      return;
    claude.clock.after(0, () => void claude.cmod.call({ to, method: conversationMethods.sessionColor, input: told }).catch((error) => {
      if (!isStillInstalling(to, error) && !isNoMethod(to, conversationMethods.sessionColor, error))
        claude.ui.warn("color:tell", `cmod: ${to} did not hear the session's color: ${messageOf(error)}`);
    }));
  };
  conversations?.onColor((told) => {
    client.recolor(told);
    for (const { mod: to } of servedParts?.declared() ?? [])
      tellColor(to, told);
  });
  const tellMetadata = (to, told) => {
    if (told === undefined || to === cmodPluginName)
      return;
    claude.clock.after(0, () => void claude.cmod.call({ to, method: conversationMethods.sessionMetadata, input: told }).catch((error) => {
      if (!isStillInstalling(to, error) && !isNoMethod(to, conversationMethods.sessionMetadata, error))
        claude.ui.warn("metadata:tell", `cmod: ${to} did not hear the session's metadata: ${messageOf(error)}`);
    }));
  };
  conversations?.onMetadata((told) => {
    client.redescribe(told);
    for (const { mod: to } of servedParts?.declared() ?? [])
      tellMetadata(to, told);
  });
  const asking = new Map;
  const replyToAsk = async (ask, replyTo) => {
    const cancel = new AbortController;
    asking.set(replyTo, cancel);
    await new Promise((resolve) => claude.clock.after(0, resolve));
    const reply = await client.answerBefore(ask.session, ask.event, ask.change, cancel.signal, ask.process).then((value) => ({ replyTo, value: value ?? null }), (error) => {
      const refusal = client.failedBefore(ask.session, ask.event, ask.change, error instanceof Error ? error : new Error(messageOf(error)));
      return refusal === undefined ? { replyTo, error: messageOf(error) } : { replyTo, value: refusal };
    });
    asking.delete(replyTo);
    if (!cancel.signal.aborted)
      await claude.cmod.call({ to: cmodPluginName, method: conversationMethods.reply, input: reply }).catch((error) => report({ id: "cmod:reply", message: "Could not send the cmod plugin the answer of a listener", error }));
  };
  router.add("cmod.call", async (e, next) => {
    if (e.to !== definition.name)
      return next(e);
    const call = e;
    if (e.method === conversationMethods.changed && call.caller === cmodPluginName) {
      const { session: changedSession, change } = e.input;
      client.changed(changedSession, change, next.signal);
      return { value: null };
    }
    if (e.method === conversationMethods.sessionColor && call.caller === cmodPluginName) {
      client.recolor(e.input);
      return { value: null };
    }
    if (e.method === conversationMethods.currentSession && definition.name === cmodPluginName && conversations !== undefined)
      return { value: { color: conversations.color(), metadata: await conversations.describedMetadata() ?? null } };
    if (e.method === conversationMethods.sessionMetadata && call.caller === cmodPluginName) {
      client.redescribe(e.input);
      return { value: null };
    }
    if (e.method === conversationMethods.cancel && call.caller === cmodPluginName) {
      const { replyTo } = e.input;
      asking.get(replyTo)?.abort(new Error(`${definition.name}: the cmod plugin cancelled this listener.`));
      provided.cancel(replyTo);
      return { value: null };
    }
    const forProvider = call.caller === undefined ? undefined : provided.answer(e.method, e.input ?? {}, call.caller, next.signal);
    if (forProvider !== undefined)
      return forProvider.then((value) => ({ value }), (error) => ({ deny: messageOf(error) }));
    const ask = beforeAskOf(call);
    if (ask?.replyTo !== undefined) {
      replyToAsk(ask, ask.replyTo);
      return { value: { isReplying: true } };
    }
    if (ask !== undefined)
      return { value: await client.answerBefore(ask.session, ask.event, ask.change, next.signal, ask.process) ?? null };
    if (e.method === partMethods.changed && call.caller !== undefined && servedParts !== undefined) {
      const update = e.input;
      if (update.parts !== undefined && conversations !== undefined) {
        tellColor(call.caller, conversations.color());
        tellMetadata(call.caller, conversations.metadata());
      }
      return { value: { isHeld: servedParts.update(call.caller, update), stylers: servedParts.stylers() } };
    }
    if (call.caller !== undefined) {
      const turn = e.method === partMethods.draw ? e.input.turn : undefined;
      const answered = area.answer(e.method, turn === undefined ? e.input : { ...e.input, turn: client.turn(turn) }, call.caller);
      if (answered !== undefined)
        return answered.catch((error) => ({ deny: `${definition.name}: ${messageOf(error)}` }));
    }
    const served = await conversations?.answer(call);
    return served ?? answerCall(definition.name, api, e);
  }, (e, error) => {
    if (e.to !== definition.name)
      return;
    const ask = beforeAskOf(e);
    return ask === undefined ? { deny: `${definition.name}: ${error.message}` } : { value: client.failedBefore(ask.session, ask.event, ask.change, error) ?? null };
  });
  const agents = toolCalls(claude, router);
  keepEngine(mod, {
    claude,
    router,
    toolCalls: agents,
    report,
    hasPermissionCheck: () => runtime.permissionRoutes() !== undefined,
    answerInput: area.answerInput,
    markdownIn: area.markdownIn,
    keepReplies: area.keepReplies,
    spawnCmod: (args, env) => spawnCmod(claude, args, session, env),
    isInstalledCopy: runtime.isInstalledCopy,
    watches,
    interfaces: provided,
    ...widgets === undefined ? {} : { widgets },
    onServeUnreached: (listener) => conversations?.onUnreached(listener),
    onStoreChange: (listener) => conversations?.onStoreChange(listener),
    storeChanged: (part) => conversations?.tellStore(part),
    reloadSession: async () => conversations?.reloadSession(),
    onReload: (reload) => conversations?.onReload(reload),
    holdMailUntil: (started) => conversations?.holdMailUntil(started),
    ...servedParts === undefined ? {} : { parts: servedParts }
  });
  const heardSession = async () => {
    const held = await whileCmodInstalls(() => claude.cmod.call({ to: cmodPluginName, method: conversationMethods.currentSession, input: null }), claude.clock.after, callDeadline.ms).catch((error) => {
      if (!isNoMethod(cmodPluginName, conversationMethods.currentSession, error))
        claude.ui.warn("session:held", `${definition.name} starts before it heard its session's metadata: ${messageOf(error)}`);
      return null;
    });
    if (!isObject(held))
      return;
    if (isObject(held["color"]))
      client.recolor(held["color"]);
    if (isObject(held["metadata"]))
      client.redescribe(held["metadata"]);
  };
  const names = new Set;
  const reserveName = (type, name, taken) => {
    const key = `${type}:${name}`;
    if (names.has(key))
      throw new Error(taken);
    names.add(key);
    return { remove: () => void names.delete(key) };
  };
  const removeUndeclaredServices = async () => {
    if (!await runtime.isInstalledCopy())
      return;
    for (const { name } of await claude.fs.list(serviceFolder(runtime.store, definition.name)).catch(ifMissing([]))) {
      const program = name.endsWith(".json") ? name.slice(0, -".json".length) : undefined;
      if (program !== undefined && !names.has(`service:${program}`))
        await runCmod(claude, ["program", definition.name, "--remove-service", "--", program], session);
    }
  };
  try {
    await failsAs("its state did not load", () => modState.load());
    await failsAs("its options did not load", () => modOptions.load(root));
    const missing = modOptions.missing;
    if (missing.length > 0)
      throw new MissingOptions(missing, missing.map((key) => definition.options?.[key]?.title ?? key));
    agentType = await failsAs("its session info did not load", async () => (await claude.session.info()).agentType);
    await failsAs("the details of its session did not load", () => followCurrent(session, undefined));
    if (definition.name !== cmodPluginName)
      await heardSession();
    bind(imports);
    const returned = await failsAs("its setup function threw", () => definition.setup(mod));
    conversations?.ready();
    api = apiOf(definition.name, returned);
    await failsAs("its open panes did not load", () => area.restorePanes());
    await client.subscribed();
    if (definition.name !== cmodPluginName)
      provided.started();
  } catch (error) {
    if (definition.name !== cmodPluginName)
      provided.started(messageOf(error));
    throw error;
  }
  area.started();
  removeUndeclaredServices().catch((error) => report({ id: "program:services", message: "Could not stop a service it no longer runs", error }));
  return { mod, added, imports, raise: client.raise, settingsLoaded, area };
}
function apiOf(name, returned) {
  if (returned === undefined || returned === null)
    return {};
  if (typeof returned !== "object" || !Object.values(returned).every((method) => typeof method === "function"))
    throw new Error(`${name}: setup returns its API, an object of methods other mods call, or nothing. It returned ${typeof returned === "object" ? "an object with values that are not methods" : typeof returned}.`);
  return returned;
}
var longestTimerMs = 2147483647;
function checkedMs(name, subject, ms) {
  if (!Number.isInteger(ms) || ms <= 0 || ms > longestTimerMs)
    throw new Error(`${name}: ${subject} is ${ms}. Give a whole number of milliseconds above 0 and at most ${longestTimerMs}.`);
  return ms;
}
function beforeAskOf(call) {
  return call.method === conversationMethods.before && call.caller === cmodPluginName ? call.input : undefined;
}
async function failsAs(subject, step) {
  try {
    return await step();
  } catch (error) {
    throw new Error(`${subject}: ${messageOf(error)}`, { cause: error });
  }
}
function progressOf({ done, total, label }) {
  return Box({ gap: 2, children: [Progress({ value: total > 0 ? done / total * 100 : 0 }), Text({ dimColor: true, wrap: "truncate-end", children: label })] });
}

// node_modules/@cmodjs/core/harness.js
var harnessEvents = {
  sessionStart: ["session.start", "classic.SessionStart", "classic.Setup"],
  sessionEnd: ["session.end", "classic.SessionEnd"],
  compact: ["session.compact", "classic.PreCompact", "classic.PostCompact"],
  messageAppend: ["session.append"],
  mail: ["session.receive"],
  measure: ["session.measure"],
  prompt: ["prompt.submit", "classic.UserPromptSubmit"],
  promptContext: ["prompt.context"],
  promptAttachment: ["prompt.attachment"],
  promptExpansion: ["classic.UserPromptExpansion", "skill.prompt"],
  turnStart: ["turn.start"],
  turnStep: ["turn.step"],
  turnEnd: ["turn.complete", "classic.Stop", "classic.StopFailure"],
  toolOffer: ["tool.list", "tool.offer"],
  toolCall: ["tool.call"],
  toolResult: ["classic.PostToolUse", "classic.PostToolUseFailure", "classic.PostToolBatch"],
  permission: ["tool.check", "classic.PermissionRequest", "classic.PermissionDenied"],
  agentOffer: ["agent.offer"],
  subagentStart: ["agent.spawn", "classic.SubagentStart"],
  subagentEnd: ["classic.SubagentStop", "classic.TeammateIdle"],
  todoCreate: ["classic.TaskCreated"],
  todoComplete: ["classic.TaskCompleted"],
  command: ["command.describe", "command.run"],
  modelChange: ["classic.PreModelSwitch", "classic.PostModelSwitch"],
  configChange: ["classic.ConfigChange"],
  directoryAdd: ["classic.DirectoryAdded"],
  instructionsLoad: ["classic.InstructionsLoaded"],
  worktree: ["classic.WorktreeCreate", "classic.WorktreeRemove"],
  notification: ["classic.Notification"],
  elicitation: ["classic.Elicitation", "classic.ElicitationResult"],
  call: ["cmod.call"]
};
function harnessEventOf(variant) {
  const found = Object.entries(harnessEvents).find(([, variants]) => variants.includes(variant));
  return found?.[0] ?? "client";
}
var withCaller = (input, next) => ({ ...input, caller: next.origin?.plugin ?? "" });
var withoutCaller = (next) => (passed) => next(Object.fromEntries(Object.entries(passed).filter(([key]) => key !== "caller")));
function createModRuntime(session, definition, ui, parts = {}) {
  const modSession = { ...session, ui };
  const lifecycle = createLifecycle(definition, parts.permissionRoutes ?? (() => {
    return;
  }), parts.options ?? {}, true, parts.serve);
  const hotkeyCommands = new Set(Object.keys(definition.hotkeys ?? {}).map((hotkey) => hotkeyCommand(definition.name, hotkey)));
  const handle = (variant, input, next) => {
    const pass = (passed) => next(passed);
    if (variant === "session.start")
      return settledAfterAbort(Promise.all([lifecycle.start(modSession, readPlugin), pass(input)]), next.signal).then(([, answer]) => answer);
    if (variant === "cmod.call")
      return lifecycle.route(variant, withCaller(input, next), withoutCaller(next), next.signal);
    if (variant === "command.describe" && hotkeyCommands.has(input.command))
      return pass(input).then((answer) => ({ ...answer, isHidden: true }));
    return lifecycle.route(variant, input, pass, next.signal);
  };
  const failed = (variant, input, next) => {
    const pass = (passed) => next(passed);
    if (variant === "cmod.call")
      return lifecycle.caught(variant, withCaller(input, next), withoutCaller(next), next);
    if (variant === "command.describe")
      return hotkeyCommands.has(input.command) ? pass(input).then((answer) => ({ ...answer, isHidden: true })) : pass(input);
    return lifecycle.caught(variant, input, pass, next);
  };
  const handler = Object.assign(handle, { failed });
  const names = [...Object.keys(harnessEvents), "client"];
  return Object.assign(Object.fromEntries(names.map((name) => [name, handler])), { touch: () => lifecycle.touch() });
}

// node_modules/@cmodjs/core/runtime/conversations.js
import { resolve as resolve5 } from "./cmod-vendor.js";

// node_modules/@cmodjs/core/runtime/device.js
var cmodAppId = "1fd8a8ee972047c4a89640fd51048522";
var sha256Block = 64;
var systems = { Darwin: "darwin", Linux: "linux" };
var machines = { arm64: "arm64", aarch64: "arm64", x86_64: "x64", amd64: "x64" };
var platformUuid = /"IOPlatformUUID" = "([0-9A-Fa-f-]{36})"/;
var machineId = /^[0-9a-f]{32}$/;
var machineIdFiles = ["/etc/machine-id", "/var/lib/dbus/machine-id"];

class MissingMachineId extends Error {
}
async function readDevice(claude, store) {
  const text = await claude.fs.read(devicePath(store)).catch(ifMissing(undefined));
  return (text === undefined ? undefined : storedDevice(text)) ?? measureDevice(claude);
}
function storedDevice(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError)
      return;
    throw error;
  }
  if (!isObject(value))
    return;
  const { id, name, os, arch } = value;
  const isDevice = typeof id === "string" && machineId.test(id) && typeof name === "string" && Object.values(systems).includes(os) && Object.values(machines).includes(arch);
  return isDevice ? { id: DeviceId.parse(id), name, os, arch } : undefined;
}
async function measureDevice(claude) {
  const output = async (argv) => {
    const { exitCode, stdout, stderr } = await claude.process.run(argv);
    if (exitCode !== 0)
      throw new Error(`cmod could not read this computer: ${argv.join(" ")} ${formatExit(exitCode, stderr)}`);
    return stdout.trim();
  };
  const [system = "", node = "", machine = ""] = (await output(["uname", "-snm"])).split(/\s+/);
  const os = systems[system];
  const arch = machines[machine];
  if (os === undefined)
    throw new Error(`cmod reads the device of macOS and Linux, and this computer runs ${system}.`);
  if (arch === undefined)
    throw new Error(`cmod reads the device of arm64 and x64 computers, and this one is ${machine}.`);
  if (os === "linux")
    return { id: DeviceId.parse(await appSpecific(await linuxMachineId(claude.fs))), name: node, os, arch };
  const [platform, name] = await Promise.all([output(["ioreg", "-rd1", "-c", "IOPlatformExpertDevice"]), output(["scutil", "--get", "LocalHostName"])]);
  const uuid = platformUuid.exec(platform)?.[1];
  if (uuid === undefined)
    throw new Error("cmod could not read this computer: ioreg -rd1 -c IOPlatformExpertDevice names no IOPlatformUUID.");
  return { id: DeviceId.parse(await appSpecific(uuid.replaceAll("-", "").toLowerCase())), name, os, arch };
}
async function linuxMachineId(fs) {
  for (const path of machineIdFiles) {
    const id = (await fs.read(path).catch(ifMissing(""))).trim();
    if (machineId.test(id))
      return id;
  }
  throw new MissingMachineId(`cmod could not read this computer: neither ${machineIdFiles.join(" nor ")} holds a machine id.`);
}
async function appSpecific(machine) {
  if (!machineId.test(machine))
    throw new Error("cmod could not read this computer: its machine id is not 32 hex digits.");
  const id = (await hmacSha256(bytesOf2(machine), bytesOf2(cmodAppId))).slice(0, 16);
  id[6] = (id[6] ?? 0) & 15 | 64;
  id[8] = (id[8] ?? 0) & 63 | 128;
  return [...id].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function hmacSha256(key, message) {
  const sha256 = async (...parts) => new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(parts.flatMap((part) => [...part]))));
  const padded = new Uint8Array(sha256Block);
  padded.set(key);
  return sha256(padded.map((byte) => byte ^ 92), await sha256(padded.map((byte) => byte ^ 54), message));
}
function bytesOf2(hex) {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

// node_modules/@cmodjs/core/runtime/conversations.js
var relayKinds = new Set(["act", "goal", "taskEnd"]);
var forkKeys = new Set(["fork", "isBackground", "at", "source"]);

// node_modules/@cmodjs/core/claude-code/session.js
var lockedRetryMs = [100, 300, 600];
var timers2 = globalThis;
async function whenUnlocked(write) {
  for (const waitMs of lockedRetryMs) {
    try {
      return await write();
    } catch (error) {
      if (!messageOf(error).includes(heldLock))
        throw error;
      await new Promise((resolve) => void timers2.setTimeout(resolve, waitMs));
    }
  }
  return write();
}
var nouns = ["plugin", "process", "fs", "http", "settings", "config", "store", "clock", "session", "prompt", "turn", "model", "command", "tool", "agent", "env", "device", "cmod"];
function forwarded(read) {
  return new Proxy({}, {
    get: (_target, key) => {
      const value = read()[key];
      return typeof value === "function" ? value.bind(read()) : value;
    },
    has: (_target, key) => (key in read()),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_target, key) => {
      const described = Reflect.getOwnPropertyDescriptor(read(), key);
      return described === undefined ? undefined : { ...described, configurable: true };
    }
  });
}
function claudeCodeSession() {
  let current;
  const table = () => {
    if (current === undefined)
      throw new Error("The mod has no Claude Code session until session.start.");
    return current;
  };
  return {
    session: Object.fromEntries(nouns.map((noun) => [noun, forwarded(() => table().session[noun])])),
    ui: forwarded(() => table().ui),
    bind(bound) {
      current = bound;
    }
  };
}

// node_modules/@cmodjs/core/claude-code/register.js
var runtime;
var bound2;
var permissionCheck;
var registeredKey = Symbol.for("cmodjs.core.registeredMod");
var handlerOf = (event) => runtime[harnessEventOf(event)];
function claudeCodeOf($, isInteractive) {
  const session = {
    plugin: { name: $.plugin.name, root: $.plugin.root },
    process: {
      run: (argv, init) => $.process.run(argv, init),
      spawn: (request) => $.process.spawn(request),
      hookEnv: () => $.process.hookEnv()
    },
    fs: {
      read: (path, range) => range === undefined ? $.fs.read(path) : $.fs.read(path, range),
      write: (path, text) => $.fs.write(path, text),
      rename: (from, to) => $.fs.rename(from, to),
      list: (path) => $.fs.list(path),
      exists: (path) => $.fs.exists(path),
      stat: (path, options) => $.fs.stat(path, options)
    },
    http: { fetch: (url, init) => $.http.fetch(url, init) },
    settings: { read: (args) => $.settings.read(args) },
    config: { list: () => $.config.list() },
    store: {
      get: (key) => $.store.get(key),
      set: (key, value) => whenUnlocked(() => $.store.set(key, value)),
      delete: (key) => whenUnlocked(() => $.store.delete(key)),
      keys: () => $.store.keys()
    },
    clock: {
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn)
    },
    session: {
      id: () => $.session.id(),
      root: () => $.session.root(),
      cwd: () => $.session.cwd(),
      model: () => $.session.model(),
      usage: (args) => $.session.usage(args),
      surfaces: () => $.session.surfaces(),
      isInteractive: async () => isInteractive ?? true,
      version: async () => (await $.session.version()).version,
      info: () => $.session.info(),
      messages: async (args) => {
        const read = args === undefined ? await $.session.messages() : await $.session.messages(args);
        if (!Array.isArray(read))
          throw new Error(`Claude Code did not give the session's messages: ${String(read.deny)}`);
        return read;
      },
      append: (args) => $.session.append(args),
      send: (args) => $.session.send(args)
    },
    prompt: { submit: (args) => $.prompt.submit(args), read: () => $.prompt.read(), fill: (args) => $.prompt.fill(args) },
    turn: { abort: (args) => $.turn.abort(args) },
    model: { complete: (request, options) => $.model.complete(request, options) },
    command: { register: (command) => $.command.register(command), list: () => $.command.list(), run: (args) => $.command.run(args) },
    tool: { register: (tool) => $.tool.register(tool), list: () => $.tool.list(), call: (input) => $.tool.call(input) },
    agent: {
      list: () => $.agent.list(),
      spawn: (args) => $.agent.spawn(args),
      call: (args, options) => $.agent.call(args, options)
    },
    env: {
      home: () => $.env.get("HOME"),
      dataHome: () => $.env.get("XDG_DATA_HOME"),
      cacheHome: () => $.env.get("XDG_CACHE_HOME"),
      configHome: () => $.env.get("CLAUDE_CONFIG_DIR"),
      browser: () => $.env.get("BROWSER"),
      sshConnection: () => $.env.get("SSH_CONNECTION"),
      display: () => $.env.get("DISPLAY"),
      waylandDisplay: () => $.env.get("WAYLAND_DISPLAY"),
      terminal: async () => ({ program: await $.env.get("TERM_PROGRAM"), ghostty: await $.env.get("GHOSTTY_RESOURCES_DIR"), wezterm: await $.env.get("WEZTERM_EXECUTABLE"), kitty: await $.env.get("KITTY_WINDOW_ID") })
    },
    device: { read: async () => readDevice(session, await cmodStore({ ...session, ui })) },
    cmod: { call: (input) => $.cmod.call(input) }
  };
  const ui = {
    log: (text, options) => $.ui.log(text, options),
    warn: (_id, text) => $.ui.log(text, { to: "debug" }),
    notice: (toolUseId, text) => $.ui.notice(toolUseId, text),
    toast: (text, options) => $.ui.toast(text, options),
    invalidate: (event, loop) => loop === undefined ? $.ui.invalidate(event) : $.ui.invalidate(event, loop),
    ask: (question, options) => $.ui.ask(question, options),
    open: (pane) => $.ui.open(pane),
    close: (pane) => $.ui.close(pane),
    panes: () => $.ui.panes(),
    scroll: (args) => $.ui.scroll(args),
    copy: (args) => $.ui.copy(args),
    focus: (args) => $.ui.focus(args),
    resolve: (render) => $.ui.resolve(render)
  };
  return { session, ui };
}
function startMod($, eventInput, passOn) {
  bound2.bind(claudeCodeOf($, eventInput.isInteractive));
  return handlerOf("session.start")("session.start", eventInput, passOn);
}
function routeToMod(_$, eventInput, passOn) {
  return recordHook(passOn.event, () => performance.now(), (timed) => handlerOf(passOn.event)(passOn.event, eventInput, timed(passOn)));
}
function routeFailure(_$, eventInput, passOn) {
  return handlerOf(passOn.event).failed(passOn.event, eventInput, passOn);
}
function routeCallToMod(_$, eventInput, passOn) {
  return handlerOf(passOn.event)(passOn.event, eventInput, passOn);
}
function routeCallFailure(_$, eventInput, passOn) {
  return handlerOf(passOn.event).failed(passOn.event, eventInput, passOn);
}
function hideHotkey(_$, eventInput, passOn) {
  return handlerOf("command.describe")("command.describe", eventInput, passOn);
}
function registerMod(addHook, definition, options) {
  registerHooks(addHook, definition, options);
  addHook("ui.render", { component: modComponents }, routeToMod).catch(routeFailure);
}
function registerHooks(addHook, definition, options, serve) {
  permissionCheck = undefined;
  globalThis[registeredKey] = definition;
  bound2 = claudeCodeSession();
  runtime = createModRuntime(bound2.session, definition, bound2.ui, { options, permissionRoutes: () => permissionCheck, ...serve === undefined ? {} : { serve } });
  addHook("session.start", startMod);
  addHook("classic.Setup", routeToMod).catch(routeFailure);
  addHook("classic.SessionStart", routeToMod).catch(routeFailure);
  addHook("classic.SessionEnd", routeToMod).catch(routeFailure);
  addHook("classic.UserPromptSubmit", routeToMod).catch(routeFailure);
  addHook("classic.UserPromptExpansion", routeToMod).catch(routeFailure);
  addHook("classic.InstructionsLoaded", routeToMod).catch(routeFailure);
  addHook("classic.ConfigChange", routeToMod).catch(routeFailure);
  addHook("classic.DirectoryAdded", routeToMod).catch(routeFailure);
  addHook("classic.PreModelSwitch", routeToMod).catch(routeFailure);
  addHook("classic.PostModelSwitch", routeToMod).catch(routeFailure);
  addHook("classic.PermissionDenied", routeToMod).catch(routeFailure);
  addHook("classic.PostToolUse", routeToMod).catch(routeFailure);
  addHook("classic.PostToolUseFailure", routeToMod).catch(routeFailure);
  addHook("classic.PostToolBatch", routeToMod).catch(routeFailure);
  addHook("classic.MessageDisplay", routeToMod).catch(routeFailure);
  addHook("classic.SubagentStart", routeToMod).catch(routeFailure);
  addHook("classic.SubagentStop", routeToMod).catch(routeFailure);
  addHook("classic.TaskCreated", routeToMod).catch(routeFailure);
  addHook("classic.TaskCompleted", routeToMod).catch(routeFailure);
  addHook("classic.TeammateIdle", routeToMod).catch(routeFailure);
  addHook("classic.Elicitation", routeToMod).catch(routeFailure);
  addHook("classic.ElicitationResult", routeToMod).catch(routeFailure);
  addHook("classic.Notification", routeToMod).catch(routeFailure);
  addHook("classic.PreCompact", routeToMod).catch(routeFailure);
  addHook("classic.PostCompact", routeToMod).catch(routeFailure);
  addHook("classic.Stop", routeToMod).catch(routeFailure);
  addHook("classic.StopFailure", routeToMod).catch(routeFailure);
  addHook("classic.WorktreeCreate", routeToMod).catch(routeFailure);
  addHook("classic.WorktreeRemove", routeToMod).catch(routeFailure);
  addHook("tool.call", routeToMod).catch(routeFailure);
  addHook("tool.list", routeToMod).catch(routeFailure);
  addHook("prompt.submit", routeToMod).catch(routeFailure);
  addHook("prompt.context", routeToMod).catch(routeFailure);
  addHook("command.run", routeToMod).catch(routeFailure);
  addHook("session.measure", routeToMod).catch(routeFailure);
  addHook("skill.prompt", routeToMod).catch(routeFailure);
  addHook("ui.press", routeToMod).catch(routeFailure);
  addHook("ui.scroll", routeToMod).catch(routeFailure);
  addHook("ui.close", routeToMod).catch(routeFailure);
  addHook("cmod.call", { to: definition.name }, routeCallToMod).catch(routeCallFailure);
  addHook("session.compact", routeToMod).catch(routeFailure);
  const hotkeyCommands = Object.keys(definition.hotkeys ?? {}).map((hotkey) => hotkeyCommand(definition.name, hotkey));
  if (hotkeyCommands.length > 0) {
    addHook("command.describe", { command: hotkeyCommands }, hideHotkey).catch(hideHotkey);
  }
}
// node_modules/@cmodjs/core/installer.js
var stepId = /^[A-Za-z0-9_-]{1,64}$/;
function checkSteps(name, steps) {
  const seen = new Set;
  for (const step of steps) {
    if (!stepId.test(step.id))
      throw new Error(`${name}: the install step "${step.id}" has no valid id. Use 1 to 64 letters, digits, "_", or "-".`);
    if (step.title.trim() === "")
      throw new Error(`${name}: the install step "${step.id}" needs a title, the line the installer shows above it.`);
    if (seen.has(step.id))
      throw new Error(`${name}: two install steps have the id "${step.id}". Give each step its own id.`);
    seen.add(step.id);
  }
}
// node_modules/@cmodjs/core/artifacts.js
var artifactHeightScript = "Math.ceil(Math.max(document.documentElement.getBoundingClientRect().height,document.body.getBoundingClientRect().bottom+parseFloat(getComputedStyle(document.body).marginBottom)))";
var sizeScript = `(()=>{const send=(message)=>parent.postMessage(message,'*');window.artifact={reply:(text)=>send({type:'artifact.reply',text:String(text)})};const size=()=>send({type:'artifact.size',height:${artifactHeightScript}});addEventListener('load',size);new ResizeObserver(size).observe(document.documentElement)})()`;

// node_modules/@cmodjs/core/mod.js
var sessions = {
  get current() {
    return bound().sessions.current;
  },
  list: (options) => bound().sessions.list(options),
  harnesses: () => bound().sessions.harnesses(),
  start: (start) => bound().sessions.start(start),
  get: (id) => bound().sessions.get(id),
  search: (text, matcher, options) => bound().sessions.search(text, matcher, options)
};
var settings = {
  user: { read: () => bound().settings.user.read(), update: (values) => bound().settings.user.update(values) },
  project: { read: () => bound().settings.project.read(), update: (values) => bound().settings.project.update(values) },
  local: { read: () => bound().settings.local.read(), update: (values) => bound().settings.local.update(values) },
  beforeChange: (matcherOrListener, listener) => bound().settings.beforeChange(matcherOrListener, listener),
  onChange: (matcherOrListener, listener) => bound().settings.onChange(matcherOrListener, listener)
};
var tools = {
  list: () => bound().tools.list(),
  onChange: (listener) => bound().tools.onChange(listener)
};
var fs = {
  read: (path) => bound().fs.read(path),
  write: (path, text) => bound().fs.write(path, text),
  exists: (path) => bound().fs.exists(path),
  find: (glob) => bound().fs.find(glob),
  list: (path) => bound().fs.list(path),
  stat: (path, options) => bound().fs.stat(path, options),
  onChange: (matcher, listener) => bound().fs.onChange(matcher, listener)
};
var process = {
  run: (argv, options) => bound().process.run(argv, options),
  spawn: (argv, options) => bound().process.spawn(argv, options)
};
var http = {
  fetch: (url, options) => bound().http.fetch(url, options)
};
var mods = {
  isLoaded: (name) => bound().mods.isLoaded(name)
};
var provide = (name, methods) => bound().provide(name, methods);
function defineMod(definition) {
  if (definition.name.trim() === "")
    throw new Error("defineMod: the mod needs a name, such as the name in .claude-plugin/plugin.json.");
  if (definition.options !== undefined)
    checkOptions(definition.name, definition.options);
  if (definition.hotkeys !== undefined)
    checkHotkeys(definition.name, definition.hotkeys);
  if (definition.installer !== undefined)
    checkSteps(definition.name, definition.installer);
  return definition;
}

// node_modules/@cmodjs/core/jobs/program.js
import { basename as basename3 } from "./cmod-vendor.js";
var backoffSeconds = [1, 2, 4, 8, 16];
var leaseCheckMs = 60000;
var staleMs = 15000;
var retryWithinMs = 1000;
var provideWithinMs = 60000;
function program(options) {
  const { command, environment, singleInstance = false, isService = false, isWebApp = false, port, targetPort, processType, socket } = options;
  return ({ mod, announce, reserveName }) => {
    const { claude, report, spawnCmod, isInstalledCopy, interfaces } = engineOf(mod);
    const [executable] = command;
    if (executable === undefined)
      throw new Error(`${mod.name}: the program has no command. Name the program on PATH and its arguments, such as ['preview-server', '--port', '0'].`);
    if (isService)
      for (const type of ["program", "service"])
        reserveName(type, basename3(executable), `${mod.name}: the service ${executable} is already added. Give each isService program its own executable.`);
    else if (singleInstance)
      reserveName("program", basename3(executable), `${mod.name}: the single instance of ${executable} is already added. Give each singleInstance program its own executable.`);
    const isElected = singleInstance || isService;
    if (isWebApp && !isElected)
      throw new Error(`${mod.name}: the web app ${executable} runs a copy per session, and your tailnet reaches one copy per computer. Add singleInstance: true or isService: true.`);
    if (port !== undefined && !isWebApp)
      throw new Error(`${mod.name}: ${executable}'s port is the tailnet port of a web app. Add isWebApp: true.`);
    if (targetPort !== undefined && !isWebApp)
      throw new Error(`${mod.name}: ${executable}'s targetPort is the listening port of a web app. Add isWebApp: true.`);
    if (isWebApp && port === undefined)
      throw new Error(`${mod.name}: the web app ${executable} needs a port, the tailnet port it is served on. Add port: 443.`);
    for (const [key, value] of [["port", port], ["targetPort", targetPort]]) {
      if (value !== undefined && !(Number.isInteger(value) && value >= 1 && value <= 65535))
        throw new Error(`${mod.name}: ${executable}'s ${key} is ${value}. Give a whole number from 1 to 65535.`);
    }
    if (port !== undefined && port < 1024 && targetPort === undefined)
      throw new Error(`${mod.name}: ${executable}'s port ${port} is below 1024, which only root may listen on. Add targetPort, the port it listens on, such as targetPort: 47380.`);
    if (processType !== undefined && !processTypes.includes(processType))
      throw new Error(`${mod.name}: ${executable}'s processType is ${String(processType)}. Give ${processTypes.join(" or ")}.`);
    if (processType !== undefined && !isService)
      throw new Error(`${mod.name}: ${executable}'s processType names the launchd class of a service. Add isService: true.`);
    if (socket !== undefined && !isService)
      throw new Error(`${mod.name}: ${executable}'s socket is held by a service manager. Add isService: true.`);
    const holderFlags = port === undefined ? [] : ["--web-app", "--port", String(port), "--target-port", String(targetPort ?? port)];
    const serviceClass = [...processType === undefined ? [] : ["--process-type", processType], ...socket === undefined ? [] : ["--socket", socket]];
    const request = { argv: command, env: { CMOD_DATA: mod.dataFolder, CMOD_CACHE: mod.cacheFolder, ...environment } };
    let state = "stopped";
    let address;
    let failure;
    let exits = 0;
    const waiting = [];
    const failing = new Set;
    let isFollowing = false;
    let isWatching = false;
    let instance;
    let leaseCheck;
    let development;
    const isSharedProcess = isService && mod.name === cmodPluginName;
    const developmentSession = () => development ??= (async () => {
      if (isSharedProcess)
        return;
      const session = await claude.session.id();
      const listed = await claude.fs.read(developmentPath(await cmodStore(claude), session)).catch(ifMissing(undefined));
      if (listed === undefined)
        return;
      const { pluginDirs } = JSON.parse(listed);
      const root = (await claude.fs.stat(claude.plugin.root, { resolve: true })).realPath;
      return Array.isArray(pluginDirs) && pluginDirs.includes(root) ? session : undefined;
    })();
    const developmentBuild = async (session) => {
      if (session === undefined)
        return;
      const build = developmentProgramPath(await cmodStore(claude), session, basename3(executable));
      return (await claude.fs.stat(build).catch(ifMissing(undefined)))?.kind === "file" ? build : undefined;
    };
    const spawn = async (isOwnService, session) => {
      if (isOwnService)
        return spawnCmod(["program", mod.name, ...holderFlags, "--service", ...serviceClass, ...Object.keys(environment ?? {}).flatMap((name) => ["--env", name]), "--", ...command], environment);
      const developing = session === undefined ? [] : ["--development", session];
      if (isElected)
        return spawnCmod(["program", mod.name, ...holderFlags, ...developing, "--no-wait", "--", ...command], environment);
      const build = await developmentBuild(session);
      return claude.process.spawn(build === undefined ? request : { ...request, argv: [build, ...command.slice(1)] });
    };
    const instanceFile = () => instance ??= Promise.all([cmodStore(claude), isElected ? developmentSession() : undefined]).then(([store, session]) => instancePath(store, mod.name, basename3(executable), session));
    const following = (run) => void run.catch((error) => report({ id: `program:${executable}:follow`, message: `Could not follow the ${executable} program`, error }));
    const stop = (reason) => {
      address = undefined;
      state = "fatal";
      failure = new Error(`${mod.name}: the ${executable} program stopped: ${reason}`);
      const retry = () => {
        exits = 0;
        failure = undefined;
        start();
      };
      report({ id: `program:${executable}`, message: `The ${executable} program stopped`, description: reason, retry });
      for (const waiter of waiting.splice(0))
        waiter.reject(failure);
      for (const fail of failing)
        fail(failure);
      failing.clear();
    };
    const ownProvider = async (name) => {
      const session = await developmentSession();
      const found = await claude.cmod.call({ to: cmodPluginName, method: interfaceMethods.provider, input: { interface: name, mod: mod.name, program: basename3(executable), ...session === undefined ? {} : { session } } });
      if (found === null)
        return;
      return (await interfaces.providers(name)).find((each) => each["mod"] === found.mod && each["program"] === found.program && each["session"] === found.session && each["device"]?.id === found.device?.id);
    };
    const providedHere = async (name) => {
      const deadline = await claude.clock.now() + provideWithinMs;
      while (state !== "fatal") {
        const asked = await claude.clock.now();
        const own = await ownProvider(name).catch((error) => {
          if (isUnanswered(error))
            return;
          throw error;
        });
        if (own !== undefined)
          return own;
        const waited = await claude.clock.now() - asked;
        if (waited < providerHoldMs)
          await new Promise((resolve) => claude.clock.after(providerHoldMs - waited, resolve));
        if (await claude.clock.now() >= deadline)
          throw new Error(`${mod.name}: the ${executable} program did not provide ${name} within ${provideWithinMs / 1000} s, and it is ${state}.`);
      }
      throw failure;
    };
    const recordedInstance = async (file) => {
      const recorded = await claude.fs.read(file).catch(ifMissing(undefined));
      if (recorded === undefined)
        return;
      const instance = JSON.parse(recorded);
      const next = typeof instance.address === "string" ? addressOf(instance.address.trim()) : undefined;
      if (next === undefined)
        return {};
      return { address: typeof instance.tailnetUrl === "string" ? { ...next, tailnetUrl: instance.tailnetUrl } : next };
    };
    const show = (next) => {
      address = next;
      state = "running";
      exits = 0;
      for (const waiter of waiting.splice(0))
        waiter.resolve(next);
    };
    const noAddress = () => new Error(`${mod.name}: the ${executable} program printed no address, because it only provides interfaces. Reach them through provider(name).`);
    const started = () => {
      if (state !== "starting")
        return;
      state = "running";
      exits = 0;
      for (const waiter of waiting.splice(0))
        waiter.reject(noAddress());
    };
    const checkLease = (file) => leaseCheck ??= (async () => {
      if (!isFollowing || await isHeld(claude, `${file}.lock`, staleMs))
        return;
      isFollowing = false;
      start();
    })().finally(() => {
      leaseCheck = undefined;
    });
    const track = async (file) => {
      if (!isFollowing)
        return;
      const instance = await recordedInstance(file);
      if (instance?.address !== undefined)
        return show(instance.address);
      if (instance !== undefined)
        return started();
      address = undefined;
      state = "starting";
      claude.clock.after(Math.random() * retryWithinMs, () => following(checkLease(file)));
    };
    let trackedMs;
    const trackChanged = async (file) => {
      const changedMs = (await claude.fs.stat(file).catch(ifMissing(undefined)))?.mtimeMs;
      if (changedMs === undefined || changedMs === trackedMs)
        return;
      trackedMs = changedMs;
      await track(file);
    };
    const serveds = () => interfaces.serveProvider(programsInterface);
    const forwardedTo = new Map;
    const forwarded = async (device) => {
      const kept = forwardedTo.get(device);
      if (kept !== undefined)
        return kept;
      const asking = serveds().forward(mod.name, basename3(executable), device);
      forwardedTo.set(device, asking);
      try {
        const address = await asking;
        if (!address.url.startsWith(`http://localhost${forwardPath}${encodeURIComponent(device)}/`))
          forwardedTo.delete(device);
        return address;
      } catch (error) {
        forwardedTo.delete(device);
        throw error;
      }
    };
    const notElected = (call) => new Error(`${mod.name}: ${call} needs the ${executable} program to run as singleInstance or isService, because only one copy of a program runs on each device.`);
    const follow = async (file) => {
      isFollowing = true;
      if (!isWatching) {
        isWatching = true;
        serveds().onChange({ mod: mod.name, program: basename3(executable) }, () => following(track(file)));
        claude.clock.every(leaseCheckMs, () => following(checkLease(file).then(() => isFollowing && state === "starting" ? trackChanged(file) : undefined)));
      }
      await track(file);
    };
    const start = async () => {
      isFollowing = false;
      address = undefined;
      state = "starting";
      let pending = "";
      let lastError = "";
      let isShown = false;
      try {
        const session = await developmentSession();
        const isOwnService = isService && session === undefined && await isInstalledCopy();
        if (isElected && !isOwnService) {
          const file = await instanceFile();
          if (await isHeld(claude, `${file}.lock`, staleMs))
            return await follow(file);
        }
        for await (const piece of await spawn(isOwnService, session)) {
          if (piece.stream === "stderr") {
            lastError = piece.text.trim().split(`
`).at(-1) ?? lastError;
            continue;
          }
          if (isShown)
            continue;
          const lines = `${pending}${piece.text}`.split(`
`);
          pending = lines.pop() ?? "";
          for (const line of lines.slice(0, 1)) {
            if (isElected && line.trim() === "held")
              return await follow(await instanceFile());
            isShown = true;
            const next = addressOf(line.trim());
            if (isElected && line.trim() === "provided")
              started();
            else if (next === undefined) {
              stop(`its first line is "${line.trim()}". Write 127.0.0.1:<port> or unix:<socket path> as the first line on standard output.`);
              return;
            } else
              show(isWebApp ? (await recordedInstance(await instanceFile()))?.address ?? next : next);
          }
        }
      } catch (error) {
        lastError = messageOf(error);
      }
      address = undefined;
      exits += 1;
      const wait = backoffSeconds[exits - 1];
      if (wait === undefined) {
        stop(`it did not start again after ${backoffSeconds.length} tries: ${lastError === "" ? "no standard error" : lastError}.`);
        return;
      }
      state = "backoff";
      claude.clock.after(wait * 1000, () => void start());
    };
    const answer = () => {
      if (state === "running")
        return address === undefined ? Promise.reject(noAddress()) : Promise.resolve(address);
      if (state === "fatal")
        return Promise.reject(failure);
      if (state === "stopped")
        start();
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    };
    announce(`the ${executable} program`);
    claude.session.surfaces().then((surfaces) => {
      if (surfaces.length > 0 && state === "stopped")
        start();
    });
    return {
      get state() {
        return state;
      },
      async ready(options) {
        const here = () => state === "running" && isFollowing ? instanceFile().then(track).then(answer) : answer();
        if (options?.device === undefined)
          return here();
        if (!isElected)
          throw notElected(`ready({ device })`);
        const own = await claude.device.read();
        return options.device === own.id || options.device === own.name ? here() : forwarded(options.device);
      },
      devices() {
        return isElected ? serveds().devices(mod.name, basename3(executable)) : Promise.reject(notElected("devices()"));
      },
      provider(name) {
        if (!isElected)
          return Promise.reject(new Error(`${mod.name}: provider(${name}) needs the ${executable} program to run as singleInstance or isService, because only one copy of a program can provide an interface.`));
        if (state === "fatal")
          return Promise.reject(failure);
        if (state === "stopped")
          start();
        return new Promise((resolve, reject) => {
          failing.add(reject);
          providedHere(name).then((own) => resolve(own), reject).finally(() => failing.delete(reject));
        });
      }
    };
  };
}
function addressOf(line) {
  const tcp = /^127\.0\.0\.1:(\d{1,5})$/.exec(line);
  if (tcp !== null)
    return { url: `http://127.0.0.1:${tcp[1]}` };
  const unix = /^unix:(\/.+)$/.exec(line);
  if (unix?.[1] !== undefined)
    return { url: "http://localhost", socketPath: unix[1] };
  return;
}

// ../../../../private/var/folders/t0/0bwlr70s62g8frgryzv4p4fr0000gn/T/cmod-publish-oneclaude-3uA4Hh/release/src/proxy.ts
var LOCAL_POOL = "http://127.0.0.1:8317";
async function baseUrlOf() {
  const env = (await settings.user.read())["env"];
  return typeof env === "object" && env !== null ? env["ANTHROPIC_BASE_URL"] : undefined;
}
async function poolOf() {
  const base = await baseUrlOf();
  return typeof base === "string" && base !== "" ? base.replace(/\/+$/, "") : LOCAL_POOL;
}
var KEY = "management-key";
async function keyOf(mod) {
  const key = await fs.read(`${mod.dataFolder}/${KEY}`).then((text) => text.trim(), () => "");
  return key === "" ? undefined : key;
}
async function saveKey(mod, key) {
  await fs.write(`${mod.dataFolder}/${KEY}`, key);
}
async function manage(mod, key, path, init = {}) {
  const headers = { Authorization: `Bearer ${key}`, ...init.body === undefined ? {} : { "Content-Type": "application/json" } };
  const pool = mod.state.memory.pool;
  const response = await http.fetch(`${pool}/v0/management${path}`, { ...init, headers }).catch((error) => {
    mod.log(`${pool} gave no answer to ${path}: ${String(error)}`);
    return;
  });
  if (response?.status === 401)
    await saveKey(mod, "");
  return response;
}

// ../../../../private/var/folders/t0/0bwlr70s62g8frgryzv4p4fr0000gn/T/cmod-publish-oneclaude-3uA4Hh/release/src/retry.ts
var RETRY_MS = [1000, 2000, 4000, 8000, 16000];
function retryOf(mod, again) {
  let failures = 0;
  let wait;
  return (isDone) => {
    wait?.stop();
    wait = undefined;
    if (isDone) {
      failures = 0;
      return;
    }
    wait = mod.after(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)], again);
  };
}

// ../../../../private/var/folders/t0/0bwlr70s62g8frgryzv4p4fr0000gn/T/cmod-publish-oneclaude-3uA4Hh/release/src/record.ts
function checked(input) {
  const { name, url, interface: provided, metadata, responses, timeoutSeconds, failOpen, observabilityMode } = input;
  if (typeof name !== "string" || name === "")
    throw new Error("a filter needs its mod's name");
  if (!url === !provided)
    throw new Error(`the ${name} filter needs a url or an interface, and not both`);
  if (metadata !== undefined && (provided === undefined || typeof metadata !== "object" || metadata === null || Array.isArray(metadata)))
    throw new Error(`the ${name} filter's metadata must be an object, beside an interface`);
  if (timeoutSeconds !== undefined && (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 120))
    throw new Error(`the ${name} filter's timeoutSeconds must be a whole number from 1 to 120`);
  return {
    name,
    ...provided === undefined ? { url } : { interface: provided, ...metadata === undefined ? {} : { metadata } },
    ...responses === true ? { responses } : {},
    ...timeoutSeconds === undefined ? {} : { timeoutSeconds },
    ...failOpen === true ? { failOpen } : {},
    ...observabilityMode === true ? { observabilityMode } : {}
  };
}
function isSame(one, other) {
  return JSON.stringify(one) === JSON.stringify(other);
}
function named(filters, name) {
  return filters.find((filter) => filter.name === name);
}
var GIT_MS = 1e4;
function placeOf(mod) {
  let known;
  return async (folder) => {
    if (known?.folder === folder)
      return known.place;
    const git = async (...args) => {
      const { exitCode, stdout } = await process.run(["git", ...args], { cwd: folder, timeoutMs: GIT_MS });
      return exitCode === 0 && stdout.trim() !== "" ? stdout.trim() : undefined;
    };
    try {
      const [checkout, origin] = await Promise.all([git("rev-parse", "--show-toplevel"), git("config", "--get", "remote.origin.url")]);
      const repository = checkout === undefined ? undefined : /([^/:]+?)(?:\.git)?\/*$/.exec(origin ?? "")?.[1];
      const place = { project: checkout ?? folder, ...repository === undefined ? {} : { repository } };
      known = { folder, place };
      return place;
    } catch (error) {
      mod.log(`Git did not name the checkout of ${folder}: ${String(error)}`);
      return { project: folder };
    }
  };
}
function recordOf2(mod, changed) {
  let saved = mod.state.session.filters;
  let agents = {};
  let confirmed;
  let turn;
  const place = placeOf(mod);
  const refused = new Map;
  const takenNow = () => {
    const { taken } = mod.state.session;
    return taken?.session === sessions.current.id ? taken.filters : [];
  };
  const state = () => JSON.parse(JSON.stringify({ saved, taken: takenNow() }));
  let told = state();
  const tell = () => {
    const now = state();
    if (isSame(now, told))
      return;
    told = now;
    changed();
  };
  const save = (next) => {
    if (isSame(next, saved))
      return;
    saved = next;
    mod.state.session.filters = next;
    tell();
  };
  const take = (taken) => {
    if (isSame(taken, mod.state.session.taken))
      return;
    mod.state.session.taken = taken;
    tell();
  };
  const refuse = (filter, before, reason) => {
    refused.set(filter.name, { filter, reason });
    if (!isSame(named(saved, filter.name), filter))
      return;
    save(saved.flatMap((each) => each.name !== filter.name ? [each] : before === undefined ? [] : [before]));
  };
  const post = async (session, wanted) => {
    const pool = await poolOf();
    if (sessions.current.id !== session)
      return true;
    mod.state.memory.pool = pool;
    if (mod.state.session.taken !== null && mod.state.session.taken.pool !== pool)
      take(null);
    const [{ project, repository }, ...running] = await Promise.all([place(sessions.current.project), ...wanted.map((filter) => mods.isLoaded(filter.name))]);
    if (sessions.current.id !== session)
      return true;
    const known = agents;
    const bodyOf = (filters) => JSON.stringify({ session, project, repository, agents: known, filters });
    const tried = async (filters) => {
      const body = bodyOf(filters);
      if (`${pool} ${body}` === confirmed)
        return "taken";
      const key = await keyOf(mod);
      if (key === undefined)
        return;
      const response = await manage(mod, key, "/plugins/oneclaude/session", { method: "POST", body });
      if (response !== undefined && !response.ok)
        mod.log(`the proxy refused the record of session ${session} with ${response.status}: ${response.text}`);
      if (response === undefined || sessions.current.id !== session)
        return;
      if (response.ok) {
        confirmed = `${pool} ${body}`;
        take({ pool, session, filters });
        return "taken";
      }
      return response.status === 400 ? { refusal: reasonOf(response.text) } : undefined;
    };
    const all = wanted.filter((_, at) => running[at]);
    const answer = await tried(all);
    if (answer === undefined)
      return sessions.current.id !== session;
    if (answer === "taken")
      return running.every(Boolean);
    const took = takenNow();
    const isAsTaken = (filter) => isSame(named(took, filter.name), filter);
    const base = all.every(isAsTaken) ? [] : took;
    const differing = all.filter((filter) => !isSame(named(base, filter.name), filter));
    let forms = new Map(base.map((filter) => [filter.name, filter]));
    for (const filter of differing) {
      const trial = new Map(forms).set(filter.name, filter);
      const filters = all.flatMap(({ name }) => trial.get(name) ?? []);
      const answered = isSame(filters, all) ? answer : await tried(filters);
      if (answered === undefined)
        return sessions.current.id !== session;
      if (answered === "taken")
        forms = trial;
      else
        refuse(filter, named(base, filter.name), answered.refusal);
    }
    const last = await tried(all.flatMap(({ name }) => forms.get(name) ?? []));
    return sessions.current.id !== session || last !== undefined && running.every(Boolean);
  };
  const start = (session) => {
    const current = { session, wanted: saved, ended: Promise.resolve() };
    turn = current;
    current.ended = post(session, saved).catch((error) => {
      mod.log(`oneclaude could not post the record of session ${session}: ${String(error)}`);
      return false;
    }).then((isSettled) => {
      if (turn === current && current.next === undefined)
        settled(isSettled);
    }).finally(() => {
      if (turn === current && current.next === undefined)
        turn = undefined;
    });
    return current.ended;
  };
  const send = () => {
    const session = sessions.current.id;
    if (turn?.session !== session)
      return start(session);
    const current = turn;
    current.next ??= current.ended.then(() => turn === current ? start(session) : undefined);
    return current.next;
  };
  const settled = retryOf(mod, () => void send());
  return {
    state,
    begin: async () => {
      if (!isSame(saved, mod.state.session.filters))
        mod.state.session.filters = saved;
      tell();
      await send();
    },
    addFilter: async (input) => {
      const filter = checked(input);
      const { name } = filter;
      refused.delete(name);
      save(named(saved, name) === undefined ? [...saved, filter] : saved.map((each) => each.name === name ? filter : each));
      const isUnderWay = turn?.session === sessions.current.id && isSame(named(turn.wanted, name), filter);
      await (isUnderWay ? turn.ended : send());
      const refusal = refused.get(name);
      if (refusal !== undefined && isSame(refusal.filter, filter))
        throw new Error(refusal.reason);
    },
    removeFilter: async ({ name }) => {
      if (named(saved, name) === undefined)
        return;
      save(saved.filter((filter) => filter.name !== name));
      await send();
    },
    addAgent: async (id, agentType) => {
      if (agents[id] === agentType)
        return;
      agents = { ...agents, [id]: agentType };
      await send();
    },
    send
  };
}
function reasonOf(text) {
  try {
    return JSON.parse(text).error ?? text;
  } catch {
    return text;
  }
}

// ../../../../private/var/folders/t0/0bwlr70s62g8frgryzv4p4fr0000gn/T/cmod-publish-oneclaude-3uA4Hh/release/src/state.ts
var initialState = {
  memory: { pool: LOCAL_POOL, keyAnswer: null },
  session: { filters: [], taken: null }
};

// ../../../../private/var/folders/t0/0bwlr70s62g8frgryzv4p4fr0000gn/T/cmod-publish-oneclaude-3uA4Hh/release/src/mod.tsx
async function checkKey(mod, key) {
  mod.state.memory.pool = await poolOf();
  const response = await http.fetch(`${mod.state.memory.pool}/v0/management/plugins/oneclaude/status`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => {
    return;
  });
  if (response?.ok === true)
    await saveKey(mod, key);
  mod.state.memory.keyAnswer = response?.ok === true ? "saved" : response?.status === 401 ? "wrong" : "unanswered";
}
var askKey = {
  id: "management-key",
  title: "CLIProxyAPI's management key",
  render: (mod) => /* @__PURE__ */ h(Box, {
    flexDirection: "column"
  }, /* @__PURE__ */ h(Text, null, "oneclaude reads and clears the proxy's blocks, and tells it each session's project, agents and filters, with the management key you set for CLIProxyAPI."), /* @__PURE__ */ h(Input, {
    key: "management-key",
    label: "› ",
    submitLabel: "save",
    onSubmit: (key) => void checkKey(mod, key)
  }), mod.state.memory.keyAnswer === "saved" ? /* @__PURE__ */ h(Text, {
    color: "success"
  }, "✔ saved") : mod.state.memory.keyAnswer === "wrong" ? /* @__PURE__ */ h(Text, {
    color: "error"
  }, "The proxy at ", mod.state.memory.pool, " refused that key.") : mod.state.memory.keyAnswer === "unanswered" ? /* @__PURE__ */ h(Text, {
    color: "error"
  }, "The proxy at ", mod.state.memory.pool, " didn't answer.") : /* @__PURE__ */ h(Text, null, "")),
  isDone: async (mod) => await keyOf(mod) !== undefined
};
async function useProxy() {
  if (await baseUrlOf() !== undefined)
    return true;
  const response = await http.fetch(`${LOCAL_POOL}/v0/resource/plugins/oneclaude/status.json`).catch(() => {
    return;
  });
  if (response?.ok !== true)
    return false;
  await settings.user.update({ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } });
  return true;
}
var oneclaude = defineMod({
  name: "oneclaude",
  state: initialState,
  installer: [askKey],
  async setup(mod) {
    mod.use(program({ command: ["oneclaude", "serve"], singleInstance: true }));
    const filters = provide("oneclaude/Filters", { state: () => record.state() });
    const record = recordOf2(mod, () => filters.tell("Change", {}));
    sessions.current.onSubagentStart((task) => {
      if (task.owner.agentType !== undefined)
        record.addAgent(task.id, task.owner.agentType);
    });
    sessions.current.onSessionStart({ source: /^(clear|resume|fork)$/ }, () => void record.begin());
    sessions.current.onCwdChange(() => void record.send());
    settings.onChange({ source: "user" }, () => void record.send());
    tools.onChange(() => void record.send());
    record.begin();
    const point = async () => pointed(await useProxy().catch((error) => {
      mod.log(`oneclaude could not point Claude Code at the proxy: ${String(error)}`);
      return false;
    }));
    const pointed = retryOf(mod, () => void point());
    point();
    return {
      addFilter: (input) => record.addFilter(input),
      removeFilter: (input) => record.removeFilter(input)
    };
  }
});

// ../../../../private/var/folders/t0/0bwlr70s62g8frgryzv4p4fr0000gn/T/cmod-publish-oneclaude-3uA4Hh/release/hooks/register.ts
function register(addHook, options) {
  registerMod(addHook, oneclaude, options);
}
export {
  register
};
