"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.campaignTerminalStates = void 0;
exports.campaignTerminalNames = campaignTerminalNames;
exports.shortCampaignProject = shortCampaignProject;
exports.renameCampaignTerminalSource = renameCampaignTerminalSource;
exports.renameCampaignTerminalText = renameCampaignTerminalText;
const function_parameters_1 = require("./function-parameters.cjs");
const symbol_annotations_1 = require("./symbol-annotations.cjs");
exports.campaignTerminalStates = { haltStates: "H", acceptStates: "T", rejectStates: "F" };
function campaignTerminalNames(project) {
    const names = new Map();
    for (const field of ["haltStates", "acceptStates", "rejectStates"]) {
        for (const name of project[field].split(",").map(name => name.trim()).filter(Boolean))
            names.set(name, exports.campaignTerminalStates[field]);
    }
    return names;
}
function shortCampaignProject(project) {
    const names = campaignTerminalNames(project);
    return { ...project, ...exports.campaignTerminalStates,
        initialState: names.get(project.initialState) ?? project.initialState,
        rules: renameCampaignTerminalSource(project.rules, names),
        sharedRules: project.sharedRules && (() => renameCampaignTerminalSource(project.sharedRules(), names)),
    };
}
/** Rename state fields, never tape symbols, directions or embedded input data.
 * This intentionally accepts unfinished rules so old editor drafts can migrate.
 */
function renameCampaignTerminalSource(source, names) {
    if (![...names].some(([from, to]) => from !== to && source.includes(from)))
        return source;
    const rename = (value) => value.replace(/\S(?:.*\S)?/u, name => names.get(name) ?? name);
    return source.split(/(\r?\n)/).map(line => {
        const text = line.trim();
        if (!text || text.startsWith("#"))
            return line;
        const indent = line.slice(0, line.length - line.trimStart().length);
        const header = (0, function_parameters_1.functionHeader)(text);
        if (header) {
            const fields = header.fields.map((field, index, fields) => {
                if (index < 2)
                    return rename(field);
                const type = (0, function_parameters_1.functionParameterType)(fields[index + 1] ?? "");
                if (type === "state" || !type && field.includes("=")) {
                    const equal = field.indexOf("=");
                    if (equal >= 0)
                        return field.slice(0, equal + 1) + rename(field.slice(equal + 1));
                }
                return field;
            });
            return `${indent}${header.name}(${fields.join(",")}):`;
        }
        const exported = /^(ret|pub|返回状态|导出状态)(\s+|:\s*)(.*)$/u.exec(text);
        if (exported)
            return indent + exported[1] + exported[2] + exported[3].split(",").map(rename).join(",");
        const { text: protectedText, restore } = (0, symbol_annotations_1.protectSymbolAnnotations)(line);
        const namedCall = /^(\s*)([^,():\s]+)(\s*:\s*)([^,():\s]+)(\s*->\s*)([^,():\s]+)(\s*)$/u.exec(protectedText);
        if (namedCall)
            return restore(namedCall[1] + rename(namedCall[2]) + namedCall[3] + namedCall[4] + namedCall[5] + rename(namedCall[6]) + namedCall[7]);
        const arrow = /->|→/.exec(protectedText);
        if (!arrow)
            return line;
        const left = protectedText.slice(0, arrow.index);
        const right = protectedText.slice(arrow.index + arrow[0].length);
        const comma = left.indexOf(",");
        const nextComma = right.indexOf(",");
        const from = comma < 0 ? rename(left) : rename(left.slice(0, comma)) + left.slice(comma);
        const to = nextComma < 0 ? rename(right) : rename(right.slice(0, nextComma)) + right.slice(nextComma);
        return restore(from + arrow[0] + to);
    }).join("");
}
function renameCampaignTerminalText(text, names) {
    let result = renameCampaignTerminalSource(text, names);
    for (const [from, to] of names) {
        if (from === to || from.length === 1)
            continue;
        const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        result = result.replace(new RegExp(`(?<![\\p{L}\\p{N}_.])${escaped}(?![\\p{L}\\p{N}_.])`, "gu"), to);
    }
    return result;
}
