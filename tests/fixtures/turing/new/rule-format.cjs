"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.compactRuleArrows = compactRuleArrows;
exports.decodeRuleSymbol = decodeRuleSymbol;
exports.encodeRuleSymbol = encodeRuleSymbol;
exports.expandImplicitRead = expandImplicitRead;
exports.formatTransition = formatTransition;
exports.formatTransitionSymbols = formatTransitionSymbols;
exports.translateSymbolNotation = translateSymbolNotation;
const symbol_annotations_1 = require("./symbol-annotations.cjs");
/** Compact arrow padding without changing function indentation or comment text. */
function compactRuleArrows(source) {
    return source.replace(/^[^\r\n]*/gm, line => {
        if (/^\s*#/.test(line))
            return line;
        const { text, restore } = (0, symbol_annotations_1.protectSymbolAnnotations)(line);
        return restore(text.replace(/[ \t]*(->|→)[ \t]*/g, "$1"));
    });
}
const whitespaceByEscape = new Map([
    ["u002c", ","],
    ["s", " "],
    ["t", "\t"],
    ["n", "\n"],
    ["r", "\r"],
    ["u00a0", "\u00a0"],
    ["u3000", "\u3000"],
]);
const whitespaceEscapes = new Map([...whitespaceByEscape].map(([escape, symbol]) => [symbol, escape]));
const escapedWhitespace = /^(\\+)(s|t|n|r|u002c|u00a0|u3000)$/i;
/** Escape a literal star run or a whitespace symbol in a rule field. */
function decodeRuleSymbol(source, specialSymbols = true) {
    if (!specialSymbols)
        return source;
    if (source.length > 1 && /^[\\/]+[-#]?$/.test(source))
        return source.slice(1);
    const match = source.match(escapedWhitespace);
    if (match)
        return match[1].length === 1 ? whitespaceByEscape.get(match[2].toLowerCase()) : source.slice(1);
    const annotated = /^(\\+)(s|t|n|r|u002c|u00a0|u3000)(#\(.*)$/i.exec(source);
    if (annotated)
        return annotated[1].length === 1 ? whitespaceByEscape.get(annotated[2].toLowerCase()) + annotated[3] : source.slice(1);
    return /^\*{2,}$/.test(source) ? source.slice(1) : (0, symbol_annotations_1.normalizeAnnotationEscapes)(source);
}
function encodeRuleSymbol(symbol, specialSymbols = true) {
    if (!specialSymbols)
        return symbol;
    if (/^[\\/]+[-#]?$/.test(symbol))
        return symbol[0] + symbol;
    const whitespace = whitespaceEscapes.get(symbol);
    if (whitespace)
        return "\\" + whitespace;
    for (const [char, escape] of whitespaceEscapes)
        if (symbol.startsWith(char + "#("))
            return "\\" + escape + symbol.slice(char.length);
    if (/^\\+(?:s|t|n|r|u002c|u00a0|u3000)#\(/i.test(symbol))
        return "\\" + symbol;
    if (escapedWhitespace.test(symbol))
        return "\\" + symbol;
    return /^\*+$/.test(symbol) ? `*${symbol}` : symbol;
}
/** Omitting the read field and its comma means an unconditional rule. */
function expandImplicitRead(source) {
    if (source.split("->").length !== 2)
        return source;
    const match = source.match(/^([^,():\s]+)\s*->\s*(.+)$/u);
    return match ? `${match[1]},*->${match[2]}` : source;
}
/** Emit complete, copyable source rather than ambiguous shorthand. */
function formatTransition(rule) { return formatTransitionSymbols(rule); }
function formatTransitionSymbols(rule, specialSymbols = true) {
    return `${rule.fromState || (specialSymbols ? "*" : "")},${rule.readSymbol ? encodeRuleSymbol(rule.readSymbol, specialSymbols) : specialSymbols ? "*" : ""}->${rule.toState},${rule.writeSymbol ? encodeRuleSymbol(rule.writeSymbol, specialSymbols) : specialSymbols ? "*" : ""},${rule.direction}`;
}
function translateSymbolNotation(source, specialSymbols = true) {
    if (!specialSymbols)
        return source;
    return source.split("\n").map(line => (0, symbol_annotations_1.visibleTapeSymbolWithMode)(decodeRuleSymbol(line))).join("\n");
}
