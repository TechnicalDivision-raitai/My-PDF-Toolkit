import { useMemo, useState } from 'react';
import { Check, Copy, Download, Info, Terminal, X } from 'lucide-react';

interface ChromeIconGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function buildPowerShellScript(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  return [
    "$ErrorActionPreference = 'Stop'",
    "$appName = 'My PDF Toolkit'",
    '$iconDir = "$env:LOCALAPPDATA\\MyPdfToolkit"',
    '$iconPath = "$iconDir\\app-icon.ico"',
    `$iconUrl = '${safeOrigin}/favicon.ico'`,
    '$dlIcon = "$env:USERPROFILE\\Downloads\\my-pdf-toolkit.ico"',
    '',
    '# 1. Prepare local .ico file',
    'New-Item -ItemType Directory -Path $iconDir -Force | Out-Null',
    'if (Test-Path $dlIcon) {',
    '  Copy-Item -Path $dlIcon -Destination $iconPath -Force',
    '} else {',
    '  $localIco = Get-ChildItem -Path "$env:LOCALAPPDATA\\Google\\Chrome\\User Data" -Filter "$appName*.ico" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1',
    '  if ($localIco) {',
    '    Copy-Item -Path $localIco.FullName -Destination $iconPath -Force',
    '  } else {',
    '    Invoke-WebRequest -Uri $iconUrl -OutFile $iconPath -UseBasicParsing',
    '  }',
    '}',
    '',
    '# 2. Find Chrome PWA ProgId(s) registered for My PDF Toolkit / .pdf',
    "$classesRoot = 'HKCU:\\Software\\Classes'",
    '$candidates = New-Object System.Collections.Generic.HashSet[string]',
    '',
    '$userChoice = (Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.pdf\\UserChoice" -ErrorAction SilentlyContinue).ProgId',
    'if ($userChoice) { [void]$candidates.Add($userChoice) }',
    '',
    'Get-ChildItem -Path $classesRoot -ErrorAction SilentlyContinue | ForEach-Object {',
    '  if ($_.PSChildName -like "Chrome.*") { [void]$candidates.Add($_.PSChildName) }',
    '}',
    '',
    '$updated = 0',
    'foreach ($progId in $candidates) {',
    '  $keyPath = "$classesRoot\\$progId"',
    '  if (-not (Test-Path $keyPath)) { continue }',
    '  $cmd = (Get-ItemProperty -Path "$keyPath\\shell\\open\\command" -ErrorAction SilentlyContinue)."(default)"',
    '  $appTitle = (Get-ItemProperty -Path "$keyPath\\Application" -ErrorAction SilentlyContinue).ApplicationName',
    '  $isChromePwa = ($cmd -match "chrome(_proxy)?\\.exe") -and ($cmd -match "--app-id=")',
    '  $isThisApp = ($appTitle -like "*$appName*") -and ($cmd -notmatch "msedge")',
    '  $hasPdfAssoc = ($progId -eq $userChoice) -or ($null -ne (Get-ItemProperty -Path "$classesRoot\\.pdf\\OpenWithProgids" -ErrorAction SilentlyContinue).$progId)',
    '',
    '  if (($isThisApp) -or ($isChromePwa -and $hasPdfAssoc)) {',
    '    $iconKey = "$keyPath\\DefaultIcon"',
    '    if (-not (Test-Path $iconKey)) { New-Item -Path $iconKey -Force | Out-Null }',
    '    Set-ItemProperty -Path $iconKey -Name "(default)" -Value "$iconPath,0"',
    '    Write-Host "Updated DefaultIcon: $progId" -ForegroundColor Green',
    '    $updated++',
    '  }',
    '}',
    '',
    'if ($updated -eq 0) {',
    '  Write-Host "No Chrome PWA registry key found for $appName." -ForegroundColor Yellow',
    '  Write-Host "Please install $appName via Chrome and set it as default for .pdf first." -ForegroundColor Yellow',
    '  return',
    '}',
    '',
    '# 3. Refresh Windows Explorer icon cache',
    'ie4uinit.exe -show',
    'Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue',
    'Start-Process explorer.exe',
    'Write-Host "Done! Icon updated ($updated entry/entries)." -ForegroundColor Cyan',
  ].join('\n');
}

export function ChromeIconGuideModal({ isOpen, onClose }: ChromeIconGuideModalProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const script = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://localhost:3000';
    return buildPowerShellScript(origin);
  }, []);

  if (!isOpen) return null;

  const handleCopy = async () => {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = script;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (ok) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2500);
        } else {
          setCopyError(true);
        }
      } catch {
        setCopyError(true);
      }
    }
  };

  const handleDownloadIcon = () => {
    const a = document.createElement('a');
    a.href = '/favicon.ico';
    a.download = 'my-pdf-toolkit.ico';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chrome-icon-guide-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-slate-900 text-white shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="chrome-icon-guide-title"
                className="text-base sm:text-lg font-bold text-slate-900"
              >
                แก้ไอคอนไฟล์ PDF สำหรับ Google Chrome (Windows)
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
                สำหรับผู้ที่ไม่ได้ใช้งาน Microsoft Edge และพบว่าไฟล์ .pdf ยังแสดงเป็นไอคอน Chrome
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm text-slate-700">
          {/* Why */}
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm">
            <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p>
              <strong>Microsoft Edge</strong> รองรับการดึงไอคอนไฟล์จากแอปอัตโนมัติ แต่หากติดตั้ง
              <strong> My PDF Toolkit</strong> ผ่าน <strong>Google Chrome</strong> บน Windows
              ค่า <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-xs">DefaultIcon</code>{' '}
              บางครั้งจะแสดงเป็นไอคอน Chrome แทน จึงสามารถรันคำสั่ง PowerShell ด้านล่างเพื่ออัปเดตให้ตรงกับไอคอนแอปได้
            </p>
          </div>

          {/* Steps */}
          <div className="space-y-2">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">วิธีใช้งาน</h3>
            <ol className="list-decimal pl-5 space-y-1.5 text-xs sm:text-sm text-slate-700">
              <li>
                ติดตั้ง <strong>My PDF Toolkit</strong> เป็นแอปผ่าน Google Chrome และตั้งให้เปิดไฟล์{' '}
                <code className="font-mono bg-slate-100 px-1 rounded">.pdf</code> เป็นค่าเริ่มต้นใน Windows Settings ก่อน
              </li>
              <li>
                (แนะนำหากใช้งานแบบออฟไลน์) กดปุ่ม <strong>ดาวน์โหลดไอคอน .ico</strong> เพื่อให้สคริปต์ใช้ไฟล์จากโฟลเดอร์ Downloads ได้ทันที
              </li>
              <li>
                กดปุ่ม <strong>คัดลอกคำสั่ง PowerShell</strong> ด้านล่าง
              </li>
              <li>
                เปิดเมนู Start พิมพ์ <strong>PowerShell</strong> แล้วเปิด <strong>Windows PowerShell</strong>{' '}
                (ไม่ต้อง Run as Administrator) วางคำสั่งแล้วกด <strong>Enter</strong>
              </li>
            </ol>
          </div>

          {/* Command Box */}
          <div className="rounded-xl border border-slate-300 overflow-hidden bg-slate-950">
            <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-mono text-slate-300">Windows PowerShell</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadIcon}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ดาวน์โหลดไอคอน .ico</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#F05A3C] hover:bg-[#e0482a] text-white'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>คัดลอกแล้ว</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>คัดลอกคำสั่ง</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <pre className="p-3 text-[11px] sm:text-xs font-mono text-slate-100 overflow-x-auto max-h-56 leading-relaxed select-all">
              <code>{script}</code>
            </pre>
          </div>

          {copyError && (
            <p className="text-xs text-red-700">
              ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคลิกเลือกข้อความในกล่องคำสั่งแล้วกด Ctrl+C
            </p>
          )}

          {/* Safety Note */}
          <p className="text-xs text-slate-500">
            หมายเหตุ: คำสั่งนี้แก้ไขเฉพาะค่า <code className="font-mono">HKCU\Software\Classes</code>{' '}
            ของผู้ใช้ปัจจุบัน และจะอัปเดตเฉพาะคีย์ <code className="font-mono">DefaultIcon</code>{' '}
            ของ Chrome PWA ชื่อ My PDF Toolkit เท่านั้น ไม่กระทบ Microsoft Edge หรือ Adobe Acrobat
            (หน้าต่าง Explorer จะรีสตาร์ตหนึ่งครั้งเพื่อรีเฟรชไอคอน หากต้องการคืนค่าเดิมสามารถเลือกโปรแกรมเริ่มต้นใหม่ใน Windows Settings ได้ทันที)
          </p>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            ปิด
          </button>
        </div>
      </div>
    </div>
  );
}
