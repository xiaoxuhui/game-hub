"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readDecimalSequenceOutput = readDecimalSequenceOutput;
const symbol_annotations_1 = require("./symbol-annotations.cjs");
/** Inspect completed words only; preserve integer precision and ignore working marks. */
function readDecimalSequenceOutput(tape) {
    const entries = tape.entries().filter(([position]) => position >= 0);
    // Compatibility with earlier saved Gijswijt machines using one whole term per cell.
    if (!entries.some(([, text]) => (0, symbol_annotations_1.visibleTapeSymbol)(text) === "|"))
        return entries.map(([, text]) => text.split("|")[0]);
    const terms = [];
    let term = "", include = false;
    for (const [, text] of entries) {
        const char = (0, symbol_annotations_1.visibleTapeSymbol)(text);
        if (char === "|") {
            if (include && term)
                terms.push(term);
            term = "";
            include = text !== "|#(pending)";
        }
        else if (/^\d$/.test(char))
            term += char;
    }
    if (include && term)
        terms.push(term);
    return terms;
}
