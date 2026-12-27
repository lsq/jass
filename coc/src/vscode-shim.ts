/**
 * VS Code API -> coc.nvim adapter.
 *
 * The existing language providers under src/provider are written against the
 * VS Code extension API. This module implements the subset of the `vscode`
 * module that those providers actually use, backed by coc.nvim.
 */
import * as path from 'path';
import * as fs from 'fs';
import * as coc from 'coc.nvim';

// ---------------------------------------------------------------------------
// Basic value types
// ---------------------------------------------------------------------------

export class Position {
    constructor(public line: number, public character: number) {}

    public isBefore(other: Position): boolean {
        return this.line < other.line || (this.line === other.line && this.character < other.character);
    }

    public isBeforeOrEqual(other: Position): boolean {
        return this.isBefore(other) || this.isEqual(other);
    }

    public isAfter(other: Position): boolean {
        return other.isBefore(this);
    }

    public isAfterOrEqual(other: Position): boolean {
        return other.isBeforeOrEqual(this);
    }

    public isEqual(other: Position): boolean {
        return this.line === other.line && this.character === other.character;
    }

    public compareTo(other: Position): number {
        if (this.line !== other.line) {
            return this.line - other.line;
        }
        return this.character - other.character;
    }

    public translate(lineDelta = 0, characterDelta = 0): Position {
        return new Position(this.line + lineDelta, this.character + characterDelta);
    }

    public with(change: { line?: number; character?: number }): Position {
        return new Position(change.line ?? this.line, change.character ?? this.character);
    }

    public static is(value: any): value is Position {
        return !!value && typeof value.line === 'number' && typeof value.character === 'number';
    }
}

export class Range {
    public start: Position;
    public end: Position;

    constructor(start: Position | number, end?: Position | number, endLine?: number, endChar?: number) {
        if (typeof start === 'number') {
            this.start = new Position(start, Number(end ?? 0));
            this.end = new Position(Number(endLine ?? start), Number(endChar ?? 0));
        } else {
            this.start = toPosition(start);
            this.end = toPosition(end as Position);
        }
    }

    public get isEmpty(): boolean {
        return this.start.isEqual(this.end);
    }

    public get isSingleLine(): boolean {
        return this.start.line === this.end.line;
    }

    public contains(positionOrRange: Position | Range): boolean {
        if (positionOrRange instanceof Range) {
            return this.contains(positionOrRange.start) && this.contains(positionOrRange.end);
        }
        const p = toPosition(positionOrRange);
        return this.start.isBeforeOrEqual(p) && this.end.isAfterOrEqual(p);
    }

    public isEqual(other: Range): boolean {
        return this.start.isEqual(other.start) && this.end.isEqual(other.end);
    }

    public intersection(other: Range): Range | undefined {
        const start = this.start.isAfter(other.start) ? this.start : other.start;
        const end = this.end.isBefore(other.end) ? this.end : other.end;
        if (start.isAfterOrEqual(end)) {
            return undefined;
        }
        return new Range(start, end);
    }

    public union(other: Range): Range {
        const start = this.start.isBefore(other.start) ? this.start : other.start;
        const end = this.end.isAfter(other.end) ? this.end : other.end;
        return new Range(start, end);
    }

    public with(change: { start?: Position; end?: Position }): Range {
        return new Range(change.start ?? this.start, change.end ?? this.end);
    }

    public static is(value: any): value is Range {
        return !!value && Position.is(value.start) && Position.is(value.end);
    }
}

export class Selection extends Range {
    public anchor: Position;
    public active: Position;

    constructor(anchor: Position | number, active?: Position | number, activeLine?: number, activeChar?: number) {
        if (typeof anchor === 'number') {
            const anchorPos = new Position(anchor, Number(active ?? 0));
            const activePos = new Position(Number(activeLine ?? anchor), Number(activeChar ?? 0));
            super(anchorPos, activePos);
            this.anchor = anchorPos;
            this.active = activePos;
        } else {
            const activePos = toPosition(active as Position);
            super(anchor, activePos);
            this.anchor = toPosition(anchor);
            this.active = activePos;
        }
    }

    public get isReversed(): boolean {
        return this.anchor.isAfter(this.active);
    }
}

export class Uri {
    private readonly _uri: any;

    private constructor(uri: any) {
        this._uri = uri;
    }

    public static file(filePath: string): Uri {
        return new Uri(coc.Uri.file(filePath));
    }

    public static parse(value: string): Uri {
        return new Uri(coc.Uri.parse(value));
    }

    public static from(components: any): Uri {
        return new Uri(coc.Uri.from(components));
    }

    public static joinPath(base: Uri, ...segments: string[]): Uri {
        if (segments.length === 0) {
            return base;
        }
        return Uri.file(path.join(base.fsPath, ...segments));
    }

    public static isUri(value: any): value is Uri {
        return value instanceof Uri;
    }

    public get scheme(): string { return this._uri.scheme; }
    public get authority(): string { return this._uri.authority || ''; }
    public get path(): string { return this._uri.path; }
    public get query(): string { return this._uri.query || ''; }
    public get fragment(): string { return this._uri.fragment || ''; }
    public get fsPath(): string { return this._uri.fsPath; }

    public with(change: any): Uri {
        return new Uri(this._uri.with(change));
    }

    public toString(): string {
        return this._uri.toString();
    }

    public toJSON(): any {
        return this._uri.toJSON();
    }
}

export class Location {
    public uri: Uri;
    public range: Range;

    constructor(uri: Uri | string, range: Range | any) {
        this.uri = toUri(uri);
        this.range = fromCocRange(range);
    }

    public static is(value: any): value is Location {
        return !!value && value.uri !== undefined && value.range !== undefined;
    }
}

export class MarkdownString {
    public value: string;
    public isTrusted: boolean | undefined = undefined;
    public supportHtml: boolean = false;

    constructor(value: string = '') {
        this.value = value;
    }

    public appendText(value: string): MarkdownString {
        this.value += value;
        return this;
    }

    public appendMarkdown(value: string): MarkdownString {
        this.value += value;
        return this;
    }

    public appendCodeblock(value: string, language: string = ''): MarkdownString {
        this.value += '\n```' + (language || '') + '\n' + value + '\n```\n';
        return this;
    }
}

export class Hover {
    constructor(public contents: any, public range?: Range) {}
}

export class CompletionItem {
    public label: string;
    public kind: number | undefined;
    public tags?: number[];
    public detail?: string;
    public documentation?: any;
    public deprecated?: boolean;
    public preselect?: boolean;
    public sortText?: string;
    public filterText?: string;
    public insertText?: string;
    public insertTextFormat?: number;
    public textEdit?: any;
    public additionalTextEdits?: any[];
    public commitCharacters?: string[];
    public command?: any;
    public data?: any;

    constructor(label: string, kind?: number) {
        this.label = label;
        this.kind = kind;
    }
}

export const CompletionItemKind = (coc as any).CompletionItemKind || {
    Text: 1, Method: 2, Function: 3, Constructor: 4, Field: 5, Variable: 6,
    Class: 7, Interface: 8, Module: 9, Property: 10, Unit: 11, Value: 12,
    Enum: 13, Keyword: 14, Snippet: 15, Color: 16, File: 17, Reference: 18,
    Folder: 19, EnumMember: 20, Constant: 21, Struct: 22, Event: 23,
    Operator: 24, TypeParameter: 25
};

export const CompletionItemTag = (coc as any).CompletionItemTag || { Deprecated: 1 };

export const DiagnosticSeverity = (coc as any).DiagnosticSeverity || {
    Error: 1, Warning: 2, Information: 3, Hint: 4
};

export const DiagnosticTag = (coc as any).DiagnosticTag || {
    Unnecessary: 1, Deprecated: 2
};

export class Diagnostic {
    public source?: string;
    public code?: string | number;
    public tags?: number[];
    public relatedInformation?: any[];

    constructor(
        public range: Range,
        public message: string,
        public severity: number = DiagnosticSeverity.Error
    ) {}
}

export const SymbolKind = (coc as any).SymbolKind || {
    File: 1, Module: 2, Namespace: 3, Package: 4, Class: 5, Method: 6,
    Property: 7, Field: 8, Constructor: 9, Enum: 10, Interface: 11,
    Function: 12, Variable: 13, Constant: 14, String: 15, Number: 16,
    Boolean: 17, Array: 18, Object: 19, Key: 20, Null: 21, EnumMember: 22,
    Struct: 23, Event: 24, Operator: 25, TypeParameter: 26
};

export class SymbolInformation {
    constructor(
        public name: string,
        public kind: number,
        public containerName: string | undefined,
        public location: Location
    ) {}
}

export class DocumentSymbol {
    public children: DocumentSymbol[] = [];

    constructor(
        public name: string,
        public detail: string,
        public kind: number,
        public range: Range,
        public selectionRange: Range
    ) {}
}

export const InlayHintKind = (coc as any).InlayHintKind || { Type: 1, Parameter: 2 };

export class InlayHint {
    public tooltip?: any;
    public paddingLeft?: boolean;
    public paddingRight?: boolean;
    public textEdits?: any[];

    constructor(public position: Position, public label: string | any[], public kind?: number) {}
}

export class ParameterInformation {
    constructor(public label: string | [number, number], public documentation?: any) {}
}

export class SignatureInformation {
    public parameters: ParameterInformation[] = [];

    constructor(public label: string, public documentation?: any) {}
}

export class SignatureHelp {
    public signatures: SignatureInformation[] = [];
    public activeSignature: number = 0;
    public activeParameter: number = 0;
}

export class TextEdit {
    constructor(public range: Range, public newText: string) {}

    public static replace(range: Range, newText: string): TextEdit {
        return new TextEdit(range, newText);
    }

    public static insert(position: Position, newText: string): TextEdit {
        return new TextEdit(new Range(position, position), newText);
    }

    public static delete(range: Range): TextEdit {
        return new TextEdit(range, '');
    }
}

export class WorkspaceEdit {
    private _changes = new Map<string, TextEdit[]>();

    public replace(uri: Uri | string, range: Range, newText: string): void {
        this._add(uri, TextEdit.replace(range, newText));
    }

    public insert(uri: Uri | string, position: Position, newText: string): void {
        this._add(uri, TextEdit.insert(position, newText));
    }

    public delete(uri: Uri | string, range: Range): void {
        this._add(uri, TextEdit.delete(range));
    }

    public set(uri: Uri | string, edits: TextEdit[]): void {
        this._changes.set(uriToString(uri), edits.slice());
    }

    public get(uri: Uri | string): TextEdit[] {
        return this._changes.get(uriToString(uri)) || [];
    }

    public entries(): [string, TextEdit[]][] {
        return Array.from(this._changes.entries());
    }

    public has(uri: Uri | string): boolean {
        return this._changes.has(uriToString(uri));
    }

    public toCoc(): any {
        const changes: { [uri: string]: any[] } = {};
        for (const [uri, edits] of this._changes.entries()) {
            changes[uri] = edits.map(edit => ({
                range: toPlainRange(edit.range),
                newText: edit.newText
            }));
        }
        return { changes };
    }

    private _add(uri: Uri | string, edit: TextEdit): void {
        const key = uriToString(uri);
        const list = this._changes.get(key);
        if (list) {
            list.push(edit);
        } else {
            this._changes.set(key, [edit]);
        }
    }
}

function createCodeActionKind(value: string): any {
    return { value, toString: () => value };
}

export const CodeActionKind = {
    Empty: createCodeActionKind(''),
    QuickFix: createCodeActionKind('quickfix'),
    Refactor: createCodeActionKind('refactor'),
    RefactorExtract: createCodeActionKind('refactor.extract'),
    RefactorInline: createCodeActionKind('refactor.inline'),
    RefactorRewrite: createCodeActionKind('refactor.rewrite'),
    Source: createCodeActionKind('source'),
    SourceOrganizeImports: createCodeActionKind('source.organizeImports'),
    SourceFixAll: createCodeActionKind('source.fixAll')
};

export class CodeAction {
    public diagnostics?: Diagnostic[];
    public edit?: WorkspaceEdit;
    public command?: any;
    public isPreferred?: boolean;

    constructor(public title: string, public kind?: any) {}
}

export class DocumentLink {
    constructor(public range: Range, public target?: Uri) {}
}

export class Color {
    constructor(public red: number, public green: number, public blue: number, public alpha: number) {}
}

export class ColorInformation {
    constructor(public range: Range, public color: Color) {}
}

export class ColorPresentation {
    constructor(public label: string) {}
}

export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
export const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 };
export const StatusBarAlignment = { Left: 1, Right: 2 };
export const TextEditorRevealType = { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 };

export class EventEmitter<T> {
    private emitter = new (coc as any).Emitter<T>();
    public event = (listener: (e: T) => any): any => this.emitter.event(listener);
    public fire(data: T): void { this.emitter.fire(data); }
    public dispose(): void { this.emitter.dispose(); }
}

export class RelativePattern {
    public baseUri: Uri;
    public pattern: string;

    constructor(base: any, pattern: string) {
        if (typeof base === 'string') {
            this.baseUri = Uri.file(base);
        } else if (base instanceof Uri) {
            this.baseUri = base;
        } else if (base && base.uri) {
            this.baseUri = toUri(base.uri);
        } else if (base && base.fsPath) {
            this.baseUri = new Uri(base);
        } else {
            this.baseUri = Uri.file('/');
        }
        this.pattern = pattern;
    }
}

// ---------------------------------------------------------------------------
// Conversion helpers
// ---------------------------------------------------------------------------

function toPosition(value: any): Position {
    if (value instanceof Position) {
        return value;
    }
    return new Position(Number(value?.line ?? 0), Number(value?.character ?? 0));
}

function fromCocPosition(value: any): Position {
    return new Position(Number(value?.line ?? 0), Number(value?.character ?? 0));
}

export function fromCocRange(value: any): Range {
    if (value instanceof Range) {
        return value;
    }
    return new Range(fromCocPosition(value?.start), fromCocPosition(value?.end));
}

function toPlainPosition(value: any): any {
    const p = toPosition(value);
    return { line: p.line, character: p.character };
}

function toPlainRange(value: any): any {
    if (!value) {
        return value;
    }
    const r = value instanceof Range ? value : fromCocRange(value);
    return {
        start: toPlainPosition(r.start),
        end: toPlainPosition(r.end)
    };
}

function toUri(value: any): Uri {
    if (value instanceof Uri) {
        return value;
    }
    if (typeof value === 'string') {
        return Uri.parse(value);
    }
    if (value && typeof value.toString === 'function' && (value.scheme || value.fsPath)) {
        // coc/vscode-uri URI instance
        return new (Uri as any)(value);
    }
    return Uri.file(String(value ?? ''));
}

function uriToString(value: any): string {
    if (value instanceof Uri) {
        return value.toString();
    }
    if (typeof value === 'string') {
        return value;
    }
    if (value && typeof value.toString === 'function') {
        return value.toString();
    }
    return String(value);
}

function markdownToMarkup(value: any): any {
    if (value === undefined || value === null) {
        return undefined;
    }
    if (value instanceof MarkdownString) {
        return { kind: 'markdown', value: value.value };
    }
    if (typeof value === 'string') {
        return { kind: 'markdown', value };
    }
    if (Array.isArray(value)) {
        return { kind: 'markdown', value: value.map(toMarkdownText).join('\n\n---\n\n') };
    }
    if (typeof value === 'object') {
        if (typeof value.value === 'string') {
            return { kind: value.kind || 'markdown', value: value.value };
        }
    }
    return { kind: 'markdown', value: String(value) };
}

function toMarkdownText(value: any): string {
    if (value instanceof MarkdownString) {
        return value.value;
    }
    if (typeof value === 'string') {
        return value;
    }
    if (value && typeof value.value === 'string') {
        return value.value;
    }
    return String(value ?? '');
}

function toCocDiagnostic(diagnostic: any): any {
    return {
        range: toPlainRange(diagnostic.range),
        severity: diagnostic.severity ?? DiagnosticSeverity.Error,
        code: diagnostic.code,
        source: diagnostic.source,
        message: diagnostic.message,
        tags: diagnostic.tags,
        relatedInformation: diagnostic.relatedInformation
    };
}

function fromCocDiagnostic(diagnostic: any): Diagnostic {
    const result = new Diagnostic(
        fromCocRange(diagnostic.range),
        diagnostic.message,
        diagnostic.severity ?? DiagnosticSeverity.Error
    );
    result.code = diagnostic.code;
    result.source = diagnostic.source;
    result.tags = diagnostic.tags;
    result.relatedInformation = diagnostic.relatedInformation;
    return result;
}

function convertLocation(loc: any): any {
    if (!loc) {
        return loc;
    }
    return {
        uri: uriToString(loc.uri),
        range: toPlainRange(loc.range)
    };
}

function convertLocationLink(link: any): any {
    if (!link) {
        return link;
    }
    return {
        originSelectionRange: link.originSelectionRange ? toPlainRange(link.originSelectionRange) : undefined,
        targetUri: uriToString(link.targetUri),
        targetRange: toPlainRange(link.targetRange),
        targetSelectionRange: link.targetSelectionRange ? toPlainRange(link.targetSelectionRange) : undefined
    };
}

function convertDefinition(result: any): any {
    if (!result) {
        return result;
    }
    if (Array.isArray(result)) {
        return result.map(item => item && item.targetUri !== undefined ? convertLocationLink(item) : convertLocation(item));
    }
    if (result.targetUri !== undefined) {
        return convertLocationLink(result);
    }
    return convertLocation(result);
}

function convertTextEdits(edits: any): any {
    if (!Array.isArray(edits)) {
        return edits;
    }
    return edits.map(edit => ({
        range: toPlainRange(edit.range),
        newText: edit.newText
    }));
}

function convertCompletionItem(item: any): any {
    if (!item) {
        return item;
    }
    const out: any = {};
    for (const key of Object.keys(item)) {
        out[key] = item[key];
    }
    if (item.label && typeof item.label !== 'string') {
        out.label = item.label.label || String(item.label);
    }
    if (item.documentation !== undefined) {
        out.documentation = markdownToMarkup(item.documentation);
    }
    if (item.textEdit) {
        out.textEdit = {
            range: toPlainRange(item.textEdit.range),
            newText: item.textEdit.newText
        };
    }
    if (item.additionalTextEdits) {
        out.additionalTextEdits = convertTextEdits(item.additionalTextEdits);
    }
    return out;
}

function convertCompletionResult(result: any): any {
    if (!result) {
        return result;
    }
    if (Array.isArray(result)) {
        return result.map(convertCompletionItem);
    }
    if (Array.isArray(result.items)) {
        return {
            isIncomplete: !!result.isIncomplete,
            items: result.items.map(convertCompletionItem)
        };
    }
    return result;
}

function convertHover(result: any): any {
    if (!result) {
        return result;
    }
    const contents = markdownToMarkup(result.contents);
    return {
        contents,
        range: result.range ? toPlainRange(result.range) : undefined
    };
}

function convertSignatureHelp(result: any): any {
    if (!result) {
        return result;
    }
    return {
        signatures: (result.signatures || []).map((sig: any) => ({
            label: sig.label,
            documentation: sig.documentation !== undefined ? markdownToMarkup(sig.documentation) : undefined,
            parameters: (sig.parameters || []).map((param: any) => ({
                label: param.label,
                documentation: param.documentation !== undefined ? markdownToMarkup(param.documentation) : undefined
            }))
        })),
        activeSignature: result.activeSignature ?? 0,
        activeParameter: result.activeParameter ?? 0
    };
}

function convertDocumentSymbol(symbol: any): any {
    if (!symbol) {
        return symbol;
    }
    return {
        name: symbol.name,
        detail: symbol.detail,
        kind: symbol.kind,
        range: toPlainRange(symbol.range),
        selectionRange: toPlainRange(symbol.selectionRange),
        children: (symbol.children || []).map(convertDocumentSymbol)
    };
}

function convertSymbolInformation(symbol: any): any {
    if (!symbol) {
        return symbol;
    }
    return {
        name: symbol.name,
        kind: symbol.kind,
        containerName: symbol.containerName,
        location: convertLocation(symbol.location)
    };
}

function convertDocumentSymbolResult(result: any): any {
    if (!Array.isArray(result)) {
        return result;
    }
    return result.map(item => {
        if (item && item.location) {
            return convertSymbolInformation(item);
        }
        return convertDocumentSymbol(item);
    });
}

function convertDocumentLink(link: any): any {
    if (!link) {
        return link;
    }
    return {
        range: toPlainRange(link.range),
        target: link.target ? uriToString(link.target) : undefined,
        tooltip: link.tooltip
    };
}

function convertInlayHints(result: any): any {
    if (!Array.isArray(result)) {
        return result;
    }
    return result.map((hint: any) => {
        const out: any = {
            position: toPlainPosition(hint.position),
            label: hint.label,
            kind: hint.kind,
            paddingLeft: hint.paddingLeft,
            paddingRight: hint.paddingRight,
            textEdits: hint.textEdits ? convertTextEdits(hint.textEdits) : undefined
        };
        if (hint.tooltip !== undefined) {
            out.tooltip = markdownToMarkup(hint.tooltip);
        }
        return out;
    });
}

function convertCodeActions(result: any): any {
    if (!Array.isArray(result)) {
        return result;
    }
    return result.map((action: any) => {
        if (!action) {
            return action;
        }
        const out: any = {
            title: action.title,
            kind: action.kind && typeof action.kind === 'object' ? action.kind.value : action.kind,
            isPreferred: action.isPreferred,
            command: action.command
        };
        if (action.diagnostics) {
            out.diagnostics = action.diagnostics.map(toCocDiagnostic);
        }
        if (action.edit) {
            out.edit = action.edit instanceof WorkspaceEdit
                ? action.edit.toCoc()
                : (action.edit.changes ? action.edit : { changes: {} });
        }
        return out;
    });
}

function mapProviderResult<T>(result: any, convert: (value: any) => T): any {
    if (result && typeof result.then === 'function') {
        return result.then(convert);
    }
    return convert(result);
}

// ---------------------------------------------------------------------------
// TextDocument wrapper
// ---------------------------------------------------------------------------

const documentCache = new WeakMap<object, VscodeDocument>();

class VscodeDocument {
    private _cachedUri?: Uri;

    constructor(private readonly _doc: any) {}

    public get uri(): Uri {
        if (!this._cachedUri) {
            this._cachedUri = toUri(this._doc.uri);
        }
        return this._cachedUri;
    }

    public get fileName(): string { return this.uri.fsPath; }
    public get isUntitled(): boolean { return this.uri.scheme === 'untitled'; }
    public get languageId(): string { return this._doc.languageId; }
    public get version(): number { return this._doc.version; }
    public get isDirty(): boolean { return !!this._doc.dirty; }
    public get isClosed(): boolean { return false; }
    public get lineCount(): number { return this._doc.lineCount; }
    public get eol(): number { return 1; }

    public getText(range?: any): string {
        if (!range) {
            return this._doc.getText();
        }
        return this._doc.getText(toPlainRange(range));
    }

    public lineAt(lineOrPosition: number | Position): any {
        const line = typeof lineOrPosition === 'number' ? lineOrPosition : lineOrPosition.line;
        const lineData = this._doc.lineAt(line);
        const range = fromCocRange(lineData.range);
        return {
            lineNumber: lineData.lineNumber,
            text: lineData.text,
            range,
            rangeIncludingLineBreak: lineData.rangeIncludingLineBreak ? fromCocRange(lineData.rangeIncludingLineBreak) : range,
            firstNonWhitespaceCharacterIndex: lineData.firstNonWhitespaceCharacterIndex,
            isEmptyOrWhitespace: lineData.isEmptyOrWhitespace
        };
    }

    public positionAt(offset: number): Position {
        return fromCocPosition(this._doc.positionAt(offset));
    }

    public offsetAt(position: Position): number {
        return this._doc.offsetAt(toPlainPosition(position));
    }

    public getWordRangeAtPosition(position: Position, regex?: RegExp): Range | undefined {
        const pos = toPosition(position);
        if (pos.line < 0 || pos.line >= this.lineCount) {
            return undefined;
        }
        const lineText: string = this.lineAt(pos.line).text;
        const pattern = regex
            ? new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g')
            : /[A-Za-z0-9_$]+/g;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(lineText)) !== null) {
            const start = match.index;
            const end = start + match[0].length;
            if (pos.character >= start && pos.character <= end) {
                return new Range(pos.line, start, pos.line, end);
            }
            if (match[0].length === 0) {
                pattern.lastIndex++;
            }
        }
        return undefined;
    }
}

export function wrapDocument(doc: any): any {
    if (!doc) {
        return doc;
    }
    if (doc instanceof VscodeDocument) {
        return doc;
    }
    // coc Document wraps a LinesTextDocument in `.textDocument`
    const inner = doc.textDocument && doc.textDocument.uri !== undefined ? doc.textDocument : doc;
    let wrapped = documentCache.get(inner);
    if (!wrapped) {
        wrapped = new VscodeDocument(inner);
        documentCache.set(inner, wrapped);
    }
    return wrapped;
}

function wrapEditor(editor: any): any {
    if (!editor) {
        return editor;
    }
    const document = wrapDocument(editor.document && editor.document.textDocument ? editor.document.textDocument : editor.document);
    return {
        document,
        selection: new Selection(new Position(0, 0), new Position(0, 0)),
        options: editor.options || { tabSize: 4, insertSpaces: true },
        visibleRanges: (editor.visibleRanges || []).map(fromCocRange),
        setDecorations(): void { /* not supported by coc.nvim */ },
        revealRange(): void { /* not supported by coc.nvim */ }
    };
}

function findDocument(uri: string): any {
    const docs = (coc.workspace as any).textDocuments || [];
    const found = docs.find((doc: any) => doc.uri === uri) ||
        docs.find((doc: any) => doc.uri.toLowerCase() === String(uri).toLowerCase());
    if (found) {
        return wrapDocument(found);
    }
    try {
        const doc = (coc.workspace as any).getDocument(uri);
        if (doc && doc.textDocument) {
            return wrapDocument(doc.textDocument);
        }
    } catch {
        // document may already be closed
    }
    return undefined;
}

// ---------------------------------------------------------------------------
// workspace facade
// ---------------------------------------------------------------------------

function toCocRelativePattern(pattern: any): any {
    if (pattern && pattern.pattern !== undefined && pattern.baseUri) {
        return new (coc as any).RelativePattern(pattern.baseUri.fsPath, pattern.pattern);
    }
    return pattern;
}

function normalizeWatcherEventUri(uri: any): Uri {
    if (uri instanceof Uri) {
        return uri;
    }
    if (uri && (uri.fsPath || uri.scheme)) {
        return new (Uri as any)(uri);
    }
    return toUri(uri);
}

export const workspace: any = {
    get workspaceFolders(): any[] {
        const folders = (coc.workspace as any).workspaceFolders || [];
        return folders.map((folder: any) => ({ uri: toUri(folder.uri), name: folder.name }));
    },
    get rootPath(): string | undefined {
        const folders = (coc.workspace as any).workspaceFolders || [];
        return folders[0]?.uri ? toUri(folders[0].uri).fsPath : (coc.workspace as any).root;
    },
    get textDocuments(): any[] {
        return ((coc.workspace as any).textDocuments || []).map(wrapDocument);
    },
    get fs(): any {
        return {
            stat: async (uri: any) => {
                const stat = await fs.promises.stat(toUri(uri).fsPath);
                return {
                    type: stat.isDirectory() ? FileType.Directory : FileType.File,
                    ctime: stat.ctimeMs,
                    mtime: stat.mtimeMs,
                    size: stat.size
                };
            },
            readFile: async (uri: any) => fs.promises.readFile(toUri(uri).fsPath),
            writeFile: async (uri: any, content: Uint8Array) => fs.promises.writeFile(toUri(uri).fsPath, content)
        };
    },
    getWorkspaceFolder(uri: any): any {
        const folder = (coc.workspace as any).getWorkspaceFolder(uriToString(uri));
        return folder ? { uri: toUri(folder.uri), name: folder.name } : undefined;
    },
    asRelativePath(pathOrUri: any, includeWorkspaceFolder?: boolean): string {
        const p = pathOrUri instanceof Uri ? pathOrUri.fsPath : pathOrUri;
        return (coc.workspace as any).asRelativePath(p, includeWorkspaceFolder);
    },
    getConfiguration(section?: string, scope?: any): any {
        const config = (coc.workspace as any).getConfiguration(section);
        return {
            get(key: string, defaultValue?: any): any {
                const value = config.get(key);
                return value === undefined ? defaultValue : value;
            },
            has(key: string): boolean {
                return config.has(key);
            },
            inspect(key: string): any {
                return config.inspect(key);
            },
            update(key: string, value: any, isUser?: any): Promise<void> {
                const user = typeof isUser === 'boolean' ? isUser : true;
                return Promise.resolve(config.update(key, value, user));
            }
        };
    },
    createFileSystemWatcher(globPattern: any, ignoreCreate?: boolean, ignoreChange?: boolean, ignoreDelete?: boolean): any {
        const watcher = (coc.workspace as any).createFileSystemWatcher(
            toCocRelativePattern(globPattern),
            ignoreCreate ?? false,
            ignoreChange ?? false,
            ignoreDelete ?? false
        );
        return {
            ignoreCreateEvents: watcher.ignoreCreateEvents,
            ignoreChangeEvents: watcher.ignoreChangeEvents,
            ignoreDeleteEvents: watcher.ignoreDeleteEvents,
            onDidCreate: (listener: any) => watcher.onDidCreate((uri: any) => listener(normalizeWatcherEventUri(uri))),
            onDidChange: (listener: any) => watcher.onDidChange((uri: any) => listener(normalizeWatcherEventUri(uri))),
            onDidDelete: (listener: any) => watcher.onDidDelete((uri: any) => listener(normalizeWatcherEventUri(uri))),
            onDidRename: (listener: any) => watcher.onDidRename((event: any) => listener({
                oldUri: normalizeWatcherEventUri(event.oldUri),
                newUri: normalizeWatcherEventUri(event.newUri)
            })),
            dispose: () => watcher.dispose()
        };
    },
    openTextDocument(uriOrPath: any): Promise<any> {
        let arg: string;
        if (uriOrPath instanceof Uri) {
            arg = uriOrPath.toString();
        } else if (typeof uriOrPath === 'string' && /^[a-zA-Z]:[\\/]/.test(uriOrPath)) {
            arg = Uri.file(uriOrPath).toString();
        } else if (typeof uriOrPath === 'string' && /^[a-zA-Z][\w+.-]*:\/\//.test(uriOrPath)) {
            arg = uriOrPath;
        } else {
            arg = Uri.file(String(uriOrPath)).toString();
        }
        return Promise.resolve((coc.workspace as any).openTextDocument(arg)).then((doc: any) => {
            return wrapDocument(doc && doc.textDocument ? doc.textDocument : doc);
        });
    },
    onDidOpenTextDocument(listener: any): any {
        return (coc.workspace as any).onDidOpenTextDocument((doc: any) => listener(wrapDocument(doc)));
    },
    onDidCloseTextDocument(listener: any): any {
        return (coc.workspace as any).onDidCloseTextDocument((doc: any) => listener(wrapDocument(doc)));
    },
    onDidSaveTextDocument(listener: any): any {
        return (coc.workspace as any).onDidSaveTextDocument((doc: any) => listener(wrapDocument(doc)));
    },
    onDidChangeTextDocument(listener: any): any {
        return (coc.workspace as any).onDidChangeTextDocument((event: any) => {
            const doc = findDocument(event.textDocument && event.textDocument.uri);
            if (doc) {
                listener({ document: doc, contentChanges: event.contentChanges || [] });
            }
        });
    },
    onDidChangeConfiguration(listener: any): any {
        return (coc.workspace as any).onDidChangeConfiguration((event: any) => listener(event));
    },
    onDidDeleteFiles(listener: any): any {
        if (typeof (coc.workspace as any).onDidDeleteFiles !== 'function') {
            return { dispose(): void { /* noop */ } };
        }
        return (coc.workspace as any).onDidDeleteFiles((event: any) => listener({
            files: (event.files || []).map(normalizeWatcherEventUri)
        }));
    },
    onDidRenameFiles(listener: any): any {
        if (typeof (coc.workspace as any).onDidRenameFiles !== 'function') {
            return { dispose(): void { /* noop */ } };
        }
        return (coc.workspace as any).onDidRenameFiles((event: any) => listener({
            files: (event.files || []).map((item: any) => ({
                oldUri: normalizeWatcherEventUri(item.oldUri),
                newUri: normalizeWatcherEventUri(item.newUri)
            }))
        }));
    },
    onDidChangeWorkspaceFolders(listener: any): any {
        if (typeof (coc.workspace as any).onDidChangeWorkspaceFolders !== 'function') {
            return { dispose(): void { /* noop */ } };
        }
        return (coc.workspace as any).onDidChangeWorkspaceFolders((event: any) => listener({
            added: (event.added || []).map((f: any) => ({ uri: toUri(f.uri), name: f.name })),
            removed: (event.removed || []).map((f: any) => ({ uri: toUri(f.uri), name: f.name }))
        }));
    }
};

// ---------------------------------------------------------------------------
// window facade
// ---------------------------------------------------------------------------

function showMessage(kind: 'showInformationMessage' | 'showWarningMessage' | 'showErrorMessage', message: string, items: any[]): Promise<any> {
    const args = items.filter(item => typeof item === 'string');
    return (coc.window as any)[kind](message, ...args);
}

export const window: any = {
    get activeTextEditor(): any {
        return wrapEditor((coc.window as any).activeTextEditor);
    },
    get visibleTextEditors(): any[] {
        return ((coc.window as any).visibleTextEditors || []).map(wrapEditor);
    },
    onDidChangeActiveTextEditor(listener: any): any {
        return (coc.window as any).onDidChangeActiveTextEditor((editor: any) => listener(wrapEditor(editor)));
    },
    onDidChangeVisibleTextEditors(listener: any): any {
        return (coc.window as any).onDidChangeVisibleTextEditors((editors: any[]) => listener((editors || []).map(wrapEditor)));
    },
    showInformationMessage(message: string, ...items: any[]): Promise<any> {
        return showMessage('showInformationMessage', message, items);
    },
    showWarningMessage(message: string, ...items: any[]): Promise<any> {
        return showMessage('showWarningMessage', message, items);
    },
    showErrorMessage(message: string, ...items: any[]): Promise<any> {
        return showMessage('showErrorMessage', message, items);
    },
    createTextEditorDecorationType(): any {
        return { key: 'jass-decoration', dispose(): void { /* noop */ } };
    },
    createOutputChannel(name: string): any {
        return (coc.window as any).createOutputChannel(name);
    },
    createStatusBarItem(alignment?: any, priority?: number): any {
        return (coc.window as any).createStatusBarItem(priority ?? 0);
    },
    async showTextDocument(document: any): Promise<any> {
        const doc = wrapDocument(document);
        await (coc.workspace as any).openResource(doc.uri.toString());
        return wrapEditor((coc.window as any).activeTextEditor);
    },
    createTerminal(): any {
        return { show(): void { /* noop */ }, sendText(): void { /* noop */ }, dispose(): void { /* noop */ } };
    }
};

// ---------------------------------------------------------------------------
// languages facade
// ---------------------------------------------------------------------------

function wrapDiagnosticCollection(collection: any): any {
    return {
        name: collection.name,
        set(uriOrEntries: any, diagnostics?: any): void {
            if (Array.isArray(uriOrEntries)) {
                for (const entry of uriOrEntries) {
                    collection.set(uriToString(entry[0]), entry[1] ? entry[1].map(toCocDiagnostic) : undefined);
                }
                return;
            }
            collection.set(uriToString(uriOrEntries), diagnostics ? diagnostics.map(toCocDiagnostic) : undefined);
        },
        delete(uri: any): void {
            collection.delete(uriToString(uri));
        },
        clear(): void {
            collection.clear();
        },
        forEach(callback: any, thisArg?: any): void {
            collection.forEach((uri: string, diagnostics: any[]) => {
                callback.call(thisArg, toUri(uri), diagnostics, this);
            });
        },
        get(uri: any): any {
            return collection.get(uriToString(uri));
        },
        has(uri: any): boolean {
            return collection.has(uriToString(uri));
        },
        dispose(): void {
            collection.dispose();
        }
    };
}

let completionProviderCounter = 0;

function wrapColorProvider(provider: any): any {
    return {
        provideDocumentColors(document: any, token: any): any {
            return mapProviderResult(
                provider.provideDocumentColors(wrapDocument(document), token),
                (result: any) => Array.isArray(result) ? result.map((info: any) => ({
                    range: toPlainRange(info.range),
                    color: {
                        red: info.color.red,
                        green: info.color.green,
                        blue: info.color.blue,
                        alpha: info.color.alpha
                    }
                })) : result
            );
        },
        provideColorPresentations(color: any, context: any, token: any): any {
            const vColor = new Color(color.red, color.green, color.blue, color.alpha);
            const vContext = {
                document: wrapDocument(context.document),
                range: fromCocRange(context.range)
            };
            return mapProviderResult(
                provider.provideColorPresentations(vColor, vContext, token),
                (result: any) => Array.isArray(result) ? result.map((item: any) => ({
                    label: item.label,
                    textEdit: item.textEdit ? {
                        range: toPlainRange(item.textEdit.range),
                        newText: item.textEdit.newText
                    } : undefined,
                    additionalTextEdits: item.additionalTextEdits ? convertTextEdits(item.additionalTextEdits) : undefined
                })) : result
            );
        }
    };
}

function wrapCompletionProvider(provider: any): any {
    const wrapped: any = {
        provideCompletionItems(document: any, position: any, token: any, context: any): any {
            return mapProviderResult(
                provider.provideCompletionItems(wrapDocument(document), fromCocPosition(position), token, context),
                convertCompletionResult
            );
        }
    };
    if (typeof provider.resolveCompletionItem === 'function') {
        wrapped.resolveCompletionItem = (item: any, token: any) => mapProviderResult(
            provider.resolveCompletionItem(convertCompletionItem(item), token),
            convertCompletionItem
        );
    }
    return wrapped;
}

export const languages: any = {
    createDiagnosticCollection(name?: string): any {
        return wrapDiagnosticCollection((coc.languages as any).createDiagnosticCollection(name));
    },
    registerCompletionItemProvider(selector: any, provider: any, ...triggerCharacters: string[]): any {
        const name = `jass${++completionProviderCounter}`;
        return (coc.languages as any).registerCompletionItemProvider(
            name,
            'J',
            selector,
            wrapCompletionProvider(provider),
            triggerCharacters,
            0
        );
    },
    registerSignatureHelpProvider(selector: any, provider: any, ...triggerCharacters: string[]): any {
        const wrapped = {
            provideSignatureHelp(document: any, position: any, token: any, context: any): any {
                return mapProviderResult(
                    provider.provideSignatureHelp(wrapDocument(document), fromCocPosition(position), token, context),
                    convertSignatureHelp
                );
            }
        };
        return (coc.languages as any).registerSignatureHelpProvider(selector, wrapped, triggerCharacters);
    },
    registerDocumentSymbolProvider(selector: any, provider: any): any {
        const wrapped = {
            provideDocumentSymbols(document: any, token: any): any {
                return mapProviderResult(
                    provider.provideDocumentSymbols(wrapDocument(document), token),
                    convertDocumentSymbolResult
                );
            }
        };
        return (coc.languages as any).registerDocumentSymbolProvider(selector, wrapped);
    },
    registerHoverProvider(selector: any, provider: any): any {
        const wrapped = {
            provideHover(document: any, position: any, token: any): any {
                return mapProviderResult(
                    provider.provideHover(wrapDocument(document), fromCocPosition(position), token),
                    convertHover
                );
            }
        };
        return (coc.languages as any).registerHoverProvider(selector, wrapped);
    },
    registerDefinitionProvider(selector: any, provider: any): any {
        const wrapped = {
            provideDefinition(document: any, position: any, token: any): any {
                return mapProviderResult(
                    provider.provideDefinition(wrapDocument(document), fromCocPosition(position), token),
                    convertDefinition
                );
            }
        };
        return (coc.languages as any).registerDefinitionProvider(selector, wrapped);
    },
    registerTypeDefinitionProvider(selector: any, provider: any): any {
        const wrapped = {
            provideTypeDefinition(document: any, position: any, token: any): any {
                return mapProviderResult(
                    provider.provideTypeDefinition(wrapDocument(document), fromCocPosition(position), token),
                    convertDefinition
                );
            }
        };
        return (coc.languages as any).registerTypeDefinitionProvider(selector, wrapped);
    },
    registerImplementationProvider(selector: any, provider: any): any {
        const wrapped = {
            provideImplementation(document: any, position: any, token: any): any {
                return mapProviderResult(
                    provider.provideImplementation(wrapDocument(document), fromCocPosition(position), token),
                    convertDefinition
                );
            }
        };
        return (coc.languages as any).registerImplementationProvider(selector, wrapped);
    },
    registerReferenceProvider(selector: any, provider: any): any {
        const wrapped = {
            provideReferences(document: any, position: any, context: any, token: any): any {
                return mapProviderResult(
                    provider.provideReferences(wrapDocument(document), fromCocPosition(position), context, token),
                    (result: any) => Array.isArray(result) ? result.map(convertLocation) : result
                );
            }
        };
        return (coc.languages as any).registerReferencesProvider(selector, wrapped);
    },
    registerWorkspaceSymbolProvider(provider: any): any {
        const wrapped = {
            provideWorkspaceSymbols(query: string, token: any): any {
                return mapProviderResult(
                    provider.provideWorkspaceSymbols(query, token),
                    (result: any) => Array.isArray(result) ? result.map(convertSymbolInformation) : result
                );
            }
        };
        if (typeof provider.resolveWorkspaceSymbol === 'function') {
            wrapped.resolveWorkspaceSymbol = (symbol: any, token: any) => mapProviderResult(
                provider.resolveWorkspaceSymbol(symbol, token),
                convertSymbolInformation
            );
        }
        return (coc.languages as any).registerWorkspaceSymbolProvider(wrapped);
    },
    registerCodeActionProvider(selector: any, provider: any, metadata?: any): any {
        const wrapped = {
            provideCodeActions(document: any, range: any, context: any, token: any): any {
                const vscodeContext = {
                    diagnostics: (context.diagnostics || []).map(fromCocDiagnostic),
                    only: context.only,
                    triggerKind: context.triggerKind
                };
                return mapProviderResult(
                    provider.provideCodeActions(wrapDocument(document), fromCocRange(range), vscodeContext, token),
                    convertCodeActions
                );
            }
        };
        if (typeof provider.resolveCodeAction === 'function') {
            wrapped.resolveCodeAction = (action: any, token: any) => mapProviderResult(
                provider.resolveCodeAction(action, token),
                convertCodeActions
            );
        }
        const kinds = metadata && metadata.providedCodeActionKinds
            ? metadata.providedCodeActionKinds.map((kind: any) => typeof kind === 'string' ? kind : kind.value)
            : undefined;
        return (coc.languages as any).registerCodeActionProvider(selector, wrapped, undefined, kinds);
    },
    registerDocumentFormattingEditProvider(selector: any, provider: any): any {
        const wrapped = {
            provideDocumentFormattingEdits(document: any, options: any, token: any): any {
                return mapProviderResult(
                    provider.provideDocumentFormattingEdits(wrapDocument(document), options, token),
                    convertTextEdits
                );
            }
        };
        return (coc.languages as any).registerDocumentFormatProvider(selector, wrapped);
    },
    registerDocumentRangeFormattingEditProvider(selector: any, provider: any): any {
        const wrapped = {
            provideDocumentRangeFormattingEdits(document: any, range: any, options: any, token: any): any {
                return mapProviderResult(
                    provider.provideDocumentRangeFormattingEdits(wrapDocument(document), fromCocRange(range), options, token),
                    convertTextEdits
                );
            }
        };
        return (coc.languages as any).registerDocumentRangeFormatProvider(selector, wrapped);
    },
    registerColorProvider(selector: any, provider: any): any {
        return (coc.languages as any).registerDocumentColorProvider(selector, wrapColorProvider(provider));
    },
    registerDocumentColorProvider(selector: any, provider: any): any {
        return (coc.languages as any).registerDocumentColorProvider(selector, wrapColorProvider(provider));
    },
    registerDocumentLinkProvider(selector: any, provider: any): any {
        const wrapped = {
            provideDocumentLinks(document: any, token: any): any {
                return mapProviderResult(
                    provider.provideDocumentLinks(wrapDocument(document), token),
                    (result: any) => Array.isArray(result) ? result.map(convertDocumentLink) : result
                );
            }
        };
        return (coc.languages as any).registerDocumentLinkProvider(selector, wrapped);
    },
    registerInlayHintsProvider(selector: any, provider: any): any {
        const wrapped = {
            provideInlayHints(document: any, range: any, token: any): any {
                return mapProviderResult(
                    provider.provideInlayHints(wrapDocument(document), fromCocRange(range), token),
                    convertInlayHints
                );
            }
        };
        return (coc.languages as any).registerInlayHintsProvider(selector, wrapped);
    },
    getDiagnostics(uri: any): any[] {
        const map = (coc as any).diagnosticManager.getDiagnostics(uriToString(uri)) || {};
        return Object.values(map).reduce((all: any[], list: any) => all.concat(list as any[]), []);
    },
    onDidChangeDiagnostics(listener: any): any {
        return (coc as any).diagnosticManager.onDidRefresh((event: any) => {
            listener({ uris: [toUri(event.uri)] });
        });
    }
};

export const commands: any = {
    registerCommand(id: string, callback: any, thisArg?: any): any {
        return (coc.commands as any).registerCommand(id, callback, thisArg);
    },
    executeCommand(command: string, ...args: any[]): Promise<any> {
        return (coc.commands as any).executeCommand(command, ...args);
    }
};

export const CancellationToken = {
    None: { isCancellationRequested: false, onCancellationRequested: () => ({ dispose(): void { /* noop */ } }) }
};
