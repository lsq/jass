/**
 * ydwe-compiler language server integration for coc.nvim.
 *
 * Uses the bundled binary in static/ and always launches it with `--lsp`.
 * On Linux/macOS the bundled binary is copied to the extension storage
 * directory and marked executable because npm/GitHub tarballs can lose the
 * executable bit.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as coc from 'coc.nvim';

export const LSP_SERVER_ARGS: readonly string[] = ['--lsp'];
const SERVER_BASENAME = 'ydwe-compiler';

export interface ServerLaunchConfig {
    command: string;
    args: string[];
}

export interface LspClientHost {
    extensionPath: string;
    storagePath: string;
    outputChannel: any;
    workspaceRoot?: string;
    onUnexpectedExit?: () => void;
}

function serverFileName(): string {
    return process.platform === 'win32' ? `${SERVER_BASENAME}.exe` : SERVER_BASENAME;
}

function isFile(candidate: string): boolean {
    try {
        return fs.statSync(candidate).isFile();
    } catch {
        return false;
    }
}

function needsRefresh(source: string, copy: string): boolean {
    try {
        const src = fs.statSync(source);
        const dst = fs.statSync(copy);
        return src.size !== dst.size || src.mtimeMs !== dst.mtimeMs;
    } catch {
        return true;
    }
}

export function resolveServerLaunch(host: LspClientHost): ServerLaunchConfig | undefined {
    const bundled = path.join(host.extensionPath, 'static', serverFileName());
    if (!isFile(bundled)) {
        host.outputChannel.appendLine(`[jass.lsp] 找不到内置语言服务器：${bundled}`);
        return undefined;
    }

    if (process.platform === 'win32') {
        return { command: bundled, args: [...LSP_SERVER_ARGS] };
    }

    try {
        const storageDir = host.storagePath || path.join(host.extensionPath, '.storage');
        const executableCopy = path.join(storageDir, serverFileName());
        fs.mkdirSync(storageDir, { recursive: true });
        if (needsRefresh(bundled, executableCopy)) {
            fs.copyFileSync(bundled, executableCopy);
        }
        fs.chmodSync(executableCopy, 0o755);
        return { command: executableCopy, args: [...LSP_SERVER_ARGS] };
    } catch (error) {
        host.outputChannel.appendLine(`[jass.lsp] 准备可执行副本失败，回退直接使用内置文件：${String(error)}`);
        return { command: bundled, args: [...LSP_SERVER_ARGS] };
    }
}

export function traceLevelFromConfig(): number {
    const level = coc.workspace.getConfiguration('jass').get<string>('lspTraceServer', 'off');
    if (level === 'verbose') {
        return coc.Trace.Verbose;
    }
    if (level === 'messages') {
        return coc.Trace.Messages;
    }
    return coc.Trace.Off;
}

export class LspClientHandle {
    private client: any;
    private _running = false;

    constructor(private readonly host: LspClientHost) {}

    public get running(): boolean {
        return this._running;
    }

    public async start(): Promise<boolean> {
        await this.stop();
        const launch = resolveServerLaunch(this.host);
        if (!launch) {
            return false;
        }

        this.host.outputChannel.appendLine(
            `[jass.lsp] 启动语言服务器：${launch.command} ${launch.args.join(' ')}` +
            (this.host.workspaceRoot ? ` (cwd=${this.host.workspaceRoot})` : '')
        );

        const serverOptions: any = {
            command: launch.command,
            args: launch.args,
            options: {
                cwd: this.host.workspaceRoot,
                env: { ...process.env }
            }
        };
        const clientOptions: any = {
            documentSelector: [
                'jass', 'jass-zinc', 'zinc',
                { scheme: 'file', pattern: '**/*.j' },
                { scheme: 'file', pattern: '**/*.jass' },
                { scheme: 'file', pattern: '**/*.ai' },
                { scheme: 'file', pattern: '**/*.zn' }
            ],
            diagnosticCollectionName: 'ydwe-compiler',
            outputChannel: this.host.outputChannel,
            progressOnInitialization: true,
            initializationOptions: {},
            // The server declares many capabilities but currently only hover and
            // diagnostics are taken over; everything else stays with the native
            // TypeScript providers in src/provider.
            disabledFeatures: [
                'completion',
                'signatureHelp',
                'references',
                'definition',
                'documentHighlight',
                'documentSymbol',
                'workspaceSymbol',
                'codeAction',
                'codeLens',
                'documentFormatting',
                'documentRangeFormatting',
                'documentOnTypeFormatting',
                'rename',
                'documentLink',
                'executeCommand',
                'typeDefinition',
                'implementation',
                'declaration',
                'colorProvider',
                'foldingRange',
                'selectionRange',
                'callHierarchy',
                'semanticTokens',
                'inlayHint',
                'inlineCompletion',
                'typeHierarchy',
                'linkedEditing',
                'pullDiagnostic'
            ],
            middleware: {
                handleDiagnostics: (uri: string, diagnostics: any[], next: any) => {
                    if (this.client) {
                        next(uri, diagnostics);
                    }
                },
                provideHover: (document: any, position: any, token: any, next: any) => {
                    return this.client ? next(document, position, token) : undefined;
                }
            }
        };

        try {
            const client = new (coc as any).LanguageClient(
                'jass',
                'JASS Language Server (ydwe-compiler)',
                serverOptions,
                clientOptions
            );
            this.client = client;
            this.applyTrace(client);
            await client.start();
            this._running = true;
            if (typeof client.onDidChangeState === 'function') {
                client.onDidChangeState((event: any) => {
                    if (this.client === client && this._running && event && event.newState === coc.State.Stopped) {
                        this._running = false;
                        this.host.outputChannel.appendLine('[jass.lsp] 语言服务器意外停止');
                        this.host.onUnexpectedExit?.();
                    }
                });
            }
            this.host.outputChannel.appendLine('[jass.lsp] 语言服务器已启动');
            return true;
        } catch (error) {
            this.host.outputChannel.appendLine(`[jass.lsp] 语言服务器启动失败：${String(error)}`);
            this._running = false;
            await this.stop();
            return false;
        }
    }

    public async stop(): Promise<void> {
        const client = this.client;
        this.client = undefined;
        this._running = false;
        if (!client) {
            return;
        }
        try {
            if (typeof client.stop === 'function') {
                await client.stop();
            }
        } catch (error) {
            this.host.outputChannel.appendLine(`[jass.lsp] 停止语言服务器时出错：${String(error)}`);
        }
    }

    public refreshTraceLevel(): void {
        if (this.client) {
            this.applyTrace(this.client);
        }
    }

    private applyTrace(client: any): void {
        const level = traceLevelFromConfig();
        if (typeof client.setTrace === 'function') {
            client.setTrace(level);
        } else {
            try {
                client.trace = level;
            } catch {
                // tracing is optional
            }
        }
    }
}
