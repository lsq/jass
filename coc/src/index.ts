/**
 * coc.nvim entry for JASS/vJass/Zinc Language Tools.
 *
 * All language providers are the same implementations used by the VS Code
 * extension (src/provider/**), connected through ./vscode-shim.
 * The optional ydwe-compiler `--lsp` server can take over diagnostics/hover,
 * matching the VS Code extension's `jass.lsp` behavior (default: enabled here).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as coc from 'coc.nvim';

import * as vscode from './vscode-shim';
import { LspClientHandle } from './lsp-client';

import { DataEnterManager } from '../../src/provider/data-enter-manager';
import { CompletionProvider } from '../../src/provider/completion-provider';
import { SignatureHelpProvider } from '../../src/provider/signature-help-provider';
import { OutlineProvider } from '../../src/provider/outline-provider';
import { HoverProvider } from '../../src/provider/hover-provider';
import { DefinitionProvider } from '../../src/provider/definition-provider';
import { TypeDefinitionProvider } from '../../src/provider/type-definition-provider';
import { ReferenceProvider } from '../../src/provider/reference-provider';
import { InlayHintsProvider } from '../../src/provider/inlay-hints-provider';
import { ImplementationProvider } from '../../src/provider/implementation-provider';
import { DiagnosticProvider } from '../../src/provider/diagnostic-provider';
import { DocumentFormattingSortEditProvider } from '../../src/provider/formatting-edit-provider';
import { JassDocumentColorProvider } from '../../src/provider/color-provider';
import { SpecialFileManager } from '../../src/provider/special/special-file-manager';
import { SpecialCompletionProvider } from '../../src/provider/special/special-completion-provider';
import { SpecialHoverProvider } from '../../src/provider/special/special-hover-provider';
import { SpecialDefinitionProvider } from '../../src/provider/special/special-definition-provider';
import { DocumentLinkProvider } from '../../src/provider/link-provider';
import { CodeActionProvider } from '../../src/provider/code-action-provider';
import { WorkspaceSymbolProvider } from '../../src/provider/workspace-symbol-provider';
import { DocumentInfoManager } from '../../src/provider/document-info-manager';
import { ZincCompletionProvider } from '../../src/provider/zinc/zinc-completion-provider';
import { ZincDefinitionProvider } from '../../src/provider/zinc/zinc-definition-provider';
import { ZincHoverProvider } from '../../src/provider/zinc/zinc-hover-provider';
import { ZincSignatureHelpProvider } from '../../src/provider/zinc/zinc-signature-help-provider';
import { ZincOutlineProvider } from '../../src/provider/zinc/zinc-outline-provider';
import { ZincDiagnosticProvider } from '../../src/provider/zinc/zinc-diagnostic-provider';
import { ZincFormattingProvider } from '../../src/provider/zinc/zinc-formatting-provider';
import { ZincInlayHintsProvider } from '../../src/provider/zinc/zinc-inlay-hints-provider';

const jassSelector: any[] = [
    { scheme: 'file', language: 'jass' },
    { scheme: 'untitled', language: 'jass' },
    // Vim has no default jass filetype for .j/.jass/.ai; match by path as well.
    { scheme: 'file', pattern: '**/*.j' },
    { scheme: 'file', pattern: '**/*.jass' },
    { scheme: 'file', pattern: '**/*.ai' }
];
const zincSelector: any[] = [
    { scheme: 'file', language: 'jass-zinc' },
    { scheme: 'untitled', language: 'jass-zinc' },
    { scheme: 'file', language: 'zinc' },
    { scheme: 'untitled', language: 'zinc' },
    { scheme: 'file', pattern: '**/*.zn' }
];

let dataEnterManager: DataEnterManager | undefined;
let outputChannel: coc.OutputChannel | undefined;

function log(message: string): void {
    outputChannel?.appendLine(`[coc-jass] ${message}`);
    console.log(`[coc-jass] ${message}`);
}

export async function activate(context: coc.ExtensionContext): Promise<void> {
    log('activating...');
    const channel = vscode.window.createOutputChannel('JASS Language Server');
    outputChannel = channel;

    // Best-effort filetype detection for Vim/Neovim. Vim has no built-in
    // filetype for .j/.jass/.ai, and coc language activation/providers rely on
    // the filetype. Only set it when the user has not configured one.
    try {
        const nvim: any = (coc.workspace as any).nvim;
        if (nvim && typeof nvim.command === 'function') {
            const group = 'coc_jass_filetype';
            void nvim.command([
                `augroup ${group}`,
                'autocmd!',
                'autocmd BufNewFile,BufRead *.j,*.jass,*.ai if empty(&filetype) | setfiletype jass | endif',
                'autocmd BufNewFile,BufRead *.zn if empty(&filetype) | setfiletype jass-zinc | endif',
                'augroup END'
            ].join('\n'), true);
            context.subscriptions.push({
                dispose: () => {
                    try {
                        void nvim.command(`autocmd! ${group} | augroup END`, true);
                    } catch {
                        // ignore cleanup errors
                    }
                }
            });
        }
    } catch (error) {
        log(`register filetype autocmd failed: ${String(error)}`);
    }

    const manager = new DataEnterManager({
        ignoreConfig: false,
        debounceDelay: 300,
        enableFileWatcher: true
    });
    dataEnterManager = manager;

    try {
        await manager.initializeWorkspace();
        log('DataEnterManager initialized');
    } catch (error) {
        log(`DataEnterManager initialize failed: ${String(error)}`);
        channel.show();
    }

    try {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        const specialFileManager = SpecialFileManager.getInstance();
        await specialFileManager.initialize(workspaceFolder?.uri.fsPath);
        context.subscriptions.push({
            dispose: () => specialFileManager.dispose()
        });
    } catch (error) {
        log(`SpecialFileManager initialize failed: ${String(error)}`);
    }

    const triggerChars = [
        '"', '/', '\\',
        ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789_.'.split('')
    ];
    const specialCompletionTriggerChars = [
        '"', "'", ...'0123456789xbBX$abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$'.split('')
    ];
    const signatureTriggerChars = [
        '(', ',', ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_'.split('')
    ];

    // ------------------------------------------------------------------
    // Providers that are always active
    // ------------------------------------------------------------------
    const alwaysDisposables: coc.Disposable[] = [];

    const completionProvider = new CompletionProvider(manager);
    const specialCompletionProvider = new SpecialCompletionProvider();
    const zincCompletionProvider = new ZincCompletionProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerCompletionItemProvider(jassSelector, completionProvider, ...triggerChars),
        vscode.languages.registerCompletionItemProvider(jassSelector, specialCompletionProvider, ...specialCompletionTriggerChars),
        vscode.languages.registerCompletionItemProvider(zincSelector, zincCompletionProvider, ...triggerChars)
    );

    const signatureHelpProvider = new SignatureHelpProvider(manager);
    const zincSignatureHelpProvider = new ZincSignatureHelpProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerSignatureHelpProvider(jassSelector, signatureHelpProvider, ...signatureTriggerChars),
        vscode.languages.registerSignatureHelpProvider(zincSelector, zincSignatureHelpProvider, ...signatureTriggerChars)
    );

    const outlineProvider = new OutlineProvider(manager);
    const zincOutlineProvider = new ZincOutlineProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerDocumentSymbolProvider(jassSelector, outlineProvider),
        vscode.languages.registerDocumentSymbolProvider(zincSelector, zincOutlineProvider)
    );

    const definitionProvider = new DefinitionProvider(manager);
    const specialDefinitionProvider = new SpecialDefinitionProvider();
    const zincDefinitionProvider = new ZincDefinitionProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerDefinitionProvider(jassSelector, definitionProvider),
        vscode.languages.registerDefinitionProvider(jassSelector, specialDefinitionProvider),
        vscode.languages.registerDefinitionProvider(zincSelector, zincDefinitionProvider)
    );

    const referenceProvider = new ReferenceProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerReferenceProvider(jassSelector, referenceProvider)
    );

    const workspaceSymbolProvider = new WorkspaceSymbolProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerWorkspaceSymbolProvider(workspaceSymbolProvider)
    );

    const implementationProvider = new ImplementationProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerImplementationProvider(jassSelector, implementationProvider)
    );

    const codeActionProvider = new CodeActionProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerCodeActionProvider(jassSelector, codeActionProvider, {
            providedCodeActionKinds: [vscode.CodeActionKind.QuickFix]
        })
    );

    const formattingProvider = new DocumentFormattingSortEditProvider();
    const zincFormattingProvider = new ZincFormattingProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerDocumentFormattingEditProvider(jassSelector, formattingProvider),
        vscode.languages.registerDocumentFormattingEditProvider(zincSelector, zincFormattingProvider),
        vscode.languages.registerDocumentRangeFormattingEditProvider(zincSelector, zincFormattingProvider)
    );

    const typeDefinitionProvider = new TypeDefinitionProvider(manager);
    alwaysDisposables.push(
        vscode.languages.registerTypeDefinitionProvider(jassSelector, typeDefinitionProvider)
    );

    const documentColorProvider = new JassDocumentColorProvider();
    alwaysDisposables.push(
        vscode.languages.registerColorProvider(jassSelector, documentColorProvider)
    );

    const documentLinkProvider = new DocumentLinkProvider();
    alwaysDisposables.push(
        vscode.languages.registerDocumentLinkProvider(jassSelector, documentLinkProvider)
    );

    context.subscriptions.push(...alwaysDisposables);

    // ------------------------------------------------------------------
    // Inlay hints (toggled by jass.hint)
    // ------------------------------------------------------------------
    let inlayHintsDisposables: coc.Disposable[] = [];
    const applyInlayHints = (): void => {
        for (const disposable of inlayHintsDisposables) {
            disposable.dispose();
        }
        inlayHintsDisposables = [];
        const hintEnabled = vscode.workspace.getConfiguration('jass').get<boolean>('hint', false);
        if (!hintEnabled) {
            return;
        }
        const inlayHintsProvider = new InlayHintsProvider(manager);
        const zincInlayHintsProvider = new ZincInlayHintsProvider(manager);
        inlayHintsDisposables = [
            vscode.languages.registerInlayHintsProvider(jassSelector, inlayHintsProvider),
            vscode.languages.registerInlayHintsProvider(zincSelector, zincInlayHintsProvider),
            { dispose: () => zincInlayHintsProvider.dispose() }
        ];
        context.subscriptions.push(...inlayHintsDisposables);
    };
    applyInlayHints();

    // ------------------------------------------------------------------
    // Diagnostics / Hover: native or ydwe-compiler --lsp
    // ------------------------------------------------------------------
    const registerNativeDiagnostics = (): coc.Disposable[] => {
        const diagnosticProvider = new DiagnosticProvider(manager);
        const zincDiagnosticProvider = new ZincDiagnosticProvider(manager);
        const onConfigReload = (): void => {
            const config = manager.getConfig();
            if (config?.diagnostics) {
                diagnosticProvider.updateDiagnosticsConfig(config.diagnostics);
            }
        };
        manager.onConfigReload(onConfigReload);
        const initialConfig = manager.getConfig();
        if (initialConfig?.diagnostics) {
            diagnosticProvider.updateDiagnosticsConfig(initialConfig.diagnostics);
        }
        return [
            diagnosticProvider.getDiagnosticCollection(),
            zincDiagnosticProvider.getDiagnosticCollection(),
            { dispose: () => manager.offConfigReload(onConfigReload) },
            { dispose: () => diagnosticProvider.dispose() },
            { dispose: () => zincDiagnosticProvider.dispose() }
        ];
    };

    const registerNativeHover = (): coc.Disposable[] => {
        const hoverProvider = new HoverProvider(manager);
        const specialHoverProvider = new SpecialHoverProvider();
        const zincHoverProvider = new ZincHoverProvider(manager);
        return [
            vscode.languages.registerHoverProvider(jassSelector, hoverProvider),
            { dispose: () => hoverProvider.dispose() },
            vscode.languages.registerHoverProvider(jassSelector, specialHoverProvider),
            vscode.languages.registerHoverProvider(zincSelector, zincHoverProvider),
            { dispose: () => zincHoverProvider.dispose() }
        ];
    };

    const lspClient = new LspClientHandle({
        extensionPath: context.extensionPath,
        storagePath: (context as any).storagePath,
        outputChannel: channel,
        workspaceRoot: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        onUnexpectedExit: () => {
            if (!disposed) {
                log('LSP 意外退出，回落到内置 TypeScript 实现');
                setNativeBackend();
            }
        }
    });

    let nativeBackendDisposables: coc.Disposable[] = [];
    let applying: Promise<void> = Promise.resolve();
    let disposed = false;

    const setNativeBackend = (): void => {
        for (const disposable of nativeBackendDisposables) {
            try {
                disposable.dispose();
            } catch (error) {
                log(`dispose native backend failed: ${String(error)}`);
            }
        }
        nativeBackendDisposables = [];
        for (const disposable of [...registerNativeDiagnostics(), ...registerNativeHover()]) {
            nativeBackendDisposables.push(disposable);
        }
    };

    const clearNativeBackend = (): void => {
        for (const disposable of nativeBackendDisposables) {
            try {
                disposable.dispose();
            } catch (error) {
                log(`dispose native backend failed: ${String(error)}`);
            }
        }
        nativeBackendDisposables = [];
    };

    const applyBackend = (): Promise<void> => {
        const run = async (): Promise<void> => {
            if (disposed) {
                return;
            }
            clearNativeBackend();
            await lspClient.stop();
            const lspEnabled = vscode.workspace.getConfiguration('jass').get<boolean>('lsp', true);
            if (lspEnabled) {
                const ok = await lspClient.start();
                if (ok) {
                    log('backend: ydwe-compiler LSP (diagnostics + hover)');
                    return;
                }
                log('backend: LSP 启动失败，回落到内置 TypeScript 实现');
            } else {
                log('backend: built-in TypeScript providers');
            }
            setNativeBackend();
        };
        applying = applying.then(run, run);
        return applying;
    };

    await applyBackend();

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event: any) => {
            if (event.affectsConfiguration('jass.lspTraceServer')) {
                lspClient.refreshTraceLevel();
            }
            if (event.affectsConfiguration('jass.lsp')) {
                void applyBackend();
            }
            if (event.affectsConfiguration('jass.hint')) {
                applyInlayHints();
            }
        })
    );

    // ------------------------------------------------------------------
    // Commands
    // ------------------------------------------------------------------
    context.subscriptions.push(
        vscode.commands.registerCommand('jass.restartLspServer', async () => {
            const enabled = vscode.workspace.getConfiguration('jass').get<boolean>('lsp', true);
            if (!enabled) {
                void vscode.window.showInformationMessage('jass.lsp 当前处于关闭状态，语言特性由内置 TypeScript 实现提供。');
                return;
            }
            await applyBackend();
            void vscode.window.showInformationMessage('JASS 语言服务器已重启。');
        }),
        vscode.commands.registerCommand('jass.showLspOutput', () => {
            channel.show();
        }),
        vscode.commands.registerCommand('jass.openReplacementSymbol', async (symbolName?: string) => {
            if (!symbolName || typeof symbolName !== 'string') {
                void vscode.window.showWarningMessage('Replacement symbol is empty');
                return;
            }
            try {
                const symbols = await workspaceSymbolProvider.provideWorkspaceSymbols(
                    symbolName,
                    { isCancellationRequested: false }
                ) || [];
                if (symbols.length === 0) {
                    void vscode.window.showWarningMessage(`Replacement symbol '${symbolName}' not found in workspace`);
                    return;
                }
                const exact = (symbols as any[]).find(item => item.name === symbolName)
                    || (symbols as any[]).find(item => item.name.toLowerCase() === symbolName.toLowerCase())
                    || symbols[0];
                const uri = exact.location.uri;
                const target = uri && typeof uri === 'object' && typeof uri.toString === 'function'
                    ? uri.toString()
                    : String(uri);
                await (coc.workspace as any).jumpTo(target, exact.location.range.start);
            } catch (error) {
                log(`openReplacementSymbol failed: ${String(error)}`);
                void vscode.window.showErrorMessage(`Failed to navigate to replacement symbol '${symbolName}'`);
            }
        }),
        vscode.commands.registerCommand('jass.showCacheStats', () => {
            if (!dataEnterManager) {
                void vscode.window.showErrorMessage('DataEnterManager is not initialized');
                return;
            }
            const stats = dataEnterManager.getCacheStats();
            const message = `JASS Cache Stats: ${stats.totalFiles} files (${stats.immutableFiles} immutable)`;
            log(message);
            channel.show();
            void vscode.window.showInformationMessage(message);
        }),
        vscode.commands.registerCommand('jass.createConfigFile', async () => {
            const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
            if (!workspaceFolder) {
                void vscode.window.showErrorMessage('No workspace folder found');
                return;
            }
            const configPath = path.join(workspaceFolder.uri.fsPath, 'jass.config.json');
            const defaultConfig = {
                excludes: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**'],
                includes: ['**/*.j', '**/*.jass', '**/*.ai', '**/*.zn'],
                standardLibraries: {
                    'common.j': './libs/common.j',
                    'common.ai': './libs/common.ai',
                    'blizzard.j': './libs/blizzard.j',
                    'DzAPI.j': './libs/DzAPI.j',
                    'war3map.j': './libs/war3map.j',
                    'AIScripts.ai': './libs/AIScripts.ai',
                    'Cheats.j': './libs/Cheats.j',
                    'InitCheats.j': './libs/InitCheats.j'
                },
                diagnostics: {
                    enable: true,
                    severity: { errors: 'error', warnings: 'warning' },
                    checkTypes: true,
                    checkUndefined: true,
                    checkUnused: false,
                    checkArrayBounds: true
                }
            };
            try {
                if (fs.existsSync(configPath)) {
                    const overwrite = await vscode.window.showWarningMessage(
                        'jass.config.json already exists. Overwrite?',
                        'Yes',
                        'No'
                    );
                    if (overwrite !== 'Yes') {
                        return;
                    }
                }
                fs.writeFileSync(configPath, JSON.stringify(defaultConfig, null, 4), 'utf-8');
                await (coc.workspace as any).openResource(vscode.Uri.file(configPath).toString());
                dataEnterManager?.reloadConfig();
                void vscode.window.showInformationMessage(`Created jass.config.json at ${configPath}`);
            } catch (error) {
                void vscode.window.showErrorMessage(`Failed to create jass.config.json: ${String(error)}`);
            }
        })
    );

    // Cleanup
    context.subscriptions.push({
        dispose: () => {
            disposed = true;
            for (const disposable of nativeBackendDisposables) {
                try { disposable.dispose(); } catch { /* ignore */ }
            }
            nativeBackendDisposables = [];
            for (const disposable of inlayHintsDisposables) {
                try { disposable.dispose(); } catch { /* ignore */ }
            }
            inlayHintsDisposables = [];
            void lspClient.stop();
            if (dataEnterManager) {
                dataEnterManager.dispose();
                dataEnterManager = undefined;
            }
            DocumentInfoManager.resetInstance();
        }
    });

    log('activated');
}

export function deactivate(): void {
    if (dataEnterManager) {
        dataEnterManager.dispose();
        dataEnterManager = undefined;
    }
    DocumentInfoManager.resetInstance();
}
