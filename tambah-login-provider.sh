#!/usr/bin/env bash
# Menambah tombol login Google / Discord / GitHub di dialog "Sign In" pada Setelan game (/game).
# Jalankan dari ROOT repo (folder yang berisi game/):   bash tambah-login-provider.sh
# Aman dijalankan berulang. Yang diubah:
#   game/src/ui/components/OAuthButtons.js   (baru: tombol bersama)
#   game/src/ui/panels/OnboardingModal.js    (memakai modul bersama; tampilannya tidak berubah)
#   game/src/services/cloud/CloudUI.js       (tombol baru di dialog Sign In Setelan)
set -euo pipefail
[ -d game/src ] || { echo "Jalankan dari root repo (folder game/src tidak ditemukan)."; exit 1; }
command -v python3 >/dev/null || { echo "python3 diperlukan."; exit 1; }

mkdir -p game/src/ui/components
cat > game/src/ui/components/OAuthButtons.js <<'OAUTHJS_EOF'
// FILE: src/ui/components/OAuthButtons.js
// Tombol login sosial (Google, Discord, GitHub), dipakai bersama oleh layar awal (OnboardingModal)
// dan dialog Masuk di Setelan (CloudUI). Logika login-nya ada di CloudService.signInWithProvider.
// Provider harus diaktifkan di Supabase (Authentication > Providers).
import { t } from '../../core/LanguageService.js';

export var OAUTH_PROVIDERS = [
    { id: 'google', svg: '<svg class="onb-oauth__ico" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>' },
    { id: 'discord', svg: '<svg class="onb-oauth__ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#5865F2" d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.292a.074.074 0 0 1 .077-.01c3.927 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.1.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>' },
    { id: 'github', svg: '<svg class="onb-oauth__ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>' }
];

var FALLBACK = { google: 'Continue with Google', discord: 'Continue with Discord', github: 'Continue with GitHub' };

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

// Teks dengan cadangan Inggris bila kunci belum ada di kamus bahasa aktif.
export function oauthText(key, fallback, params) {
    var v = t(key, params);
    return (v && v !== key) ? v : fallback;
}

export function oauthLabel(id) { return oauthText('onb.auth.' + id, FALLBACK[id] || id); }

// attr = nama atribut penanda tombol, mis. 'data-onb-oauth' atau 'data-ca-oauth'.
export function oauthButtonsHtml(attr) {
    return '<div class="onb-oauth-list">' + OAUTH_PROVIDERS.map(function (p) {
        return '<button type="button" class="onb-google onb-oauth" ' + attr + '="' + p.id + '">' + p.svg +
            '<span>' + esc(oauthLabel(p.id)) + '</span></button>';
    }).join('') + '</div>';
}
OAUTHJS_EOF
echo "OAuthButtons.js ditulis."

python3 - . <<'PATCH_EOF'
import re, sys, os
root = sys.argv[1]
def rd(p): return open(p, encoding='utf-8').read()
def wr(p, s): open(p, 'w', encoding='utf-8').write(s)

# --- OnboardingModal: pakai modul bersama ---
p = os.path.join(root, 'game/src/ui/panels/OnboardingModal.js')
s = rd(p)
if "oauthButtonsHtml" in s:
    print("OnboardingModal sudah dipatch, dilewati.")
else:
    m = re.search(r"// Tombol login sosial \(Google, Discord, GitHub\)[^\n]*\nvar _OAUTH_PROVIDERS = \[\n.*?\n\];\n\nfunction _oauthButtons\(\) \{\n.*?\n\}\n", s, re.S)
    if not m:
        print("PERINGATAN: blok tombol di OnboardingModal tidak ditemukan; dilewati."); 
    else:
        s = s[:m.start()] + "function _oauthButtons() { return oauthButtonsHtml('data-onb-oauth'); }\n" + s[m.end():]
        imp = "import { isCloudConfigured } from '../../services/cloud/supabase.config.js';\n"
        assert imp in s
        s = s.replace(imp, imp + "import { oauthButtonsHtml } from '../components/OAuthButtons.js';\n", 1)
        wr(p, s); print("OnboardingModal dipatch.")

# --- CloudUI: tombol di dialog Masuk (Setelan) ---
p = os.path.join(root, 'game/src/services/cloud/CloudUI.js')
s = rd(p)
if "data-ca-oauth" in s:
    print("CloudUI sudah dipatch, dilewati.")
else:
    imp = "import { isCloudConfigured, CLOUD } from './supabase.config.js';\n"
    assert imp in s
    s = s.replace(imp, imp + "import { oauthButtonsHtml, oauthText } from '../../ui/components/OAuthButtons.js';\n", 1)

    old = "        '<label class=\"field-label\">' + esc(t('cloud.auth.email')) + '</label>' +\n        '<input class=\"field-input\" type=\"email\" data-ca-email"
    new = ("        oauthButtonsHtml('data-ca-oauth') +\n"
           "        '<div class=\"onb-or\" aria-hidden=\"true\"><span>' + esc(oauthText('onb.auth.or', 'or')) + '</span></div>' +\n" + old)
    assert old in s
    s = s.replace(old, new, 1)

    old2 = "        if (e.target.closest('[data-ca-submit]')) { submit(); return; }\n"
    new2 = old2 + """        var oa = e.target.closest('[data-ca-oauth]');
        if (oa) {
            if (busy || oa.disabled) return;
            var prov = oa.getAttribute('data-ca-oauth');
            var pname = prov.charAt(0).toUpperCase() + prov.slice(1);
            var obtns = root.querySelectorAll('[data-ca-oauth]');
            var olbl = oa.querySelector('span'), olbl0 = olbl ? olbl.textContent : '';
            obtns.forEach(function (b) { b.disabled = true; });
            if (olbl) olbl.textContent = oauthText('onb.auth.redirecting', 'Redirecting to ' + pname + '…', { provider: pname });
            var orr = await CloudService.signInWithProvider(prov);
            if (orr && orr.ok) {
                // Halaman dialihkan ke provider. Bila pemain menekan Back, aktifkan tombol lagi.
                setTimeout(function () { obtns.forEach(function (b) { if (b.isConnected) b.disabled = false; }); if (olbl && oa.isConnected) olbl.textContent = olbl0; }, 10000);
                return;
            }
            obtns.forEach(function (b) { if (b.isConnected) b.disabled = false; });
            if (olbl && oa.isConnected) olbl.textContent = olbl0;
            showMsg(oauthText('onb.auth.oauth_fail', pname + ' sign-in is not available right now. Try again or use email.', { provider: pname }), 'err');
            return;
        }
"""
    assert old2 in s
    s = s.replace(old2, new2, 1)
    wr(p, s); print("CloudUI dipatch.")

# --- modul bersama ---
dst = os.path.join(root, 'game/src/ui/components/OAuthButtons.js')
os.makedirs(os.path.dirname(dst), exist_ok=True)
print("OAuthButtons.js sudah ada, ditimpa." if os.path.exists(dst) else "OAuthButtons.js dibuat.")
PATCH_EOF

cat <<'MSG'

Selesai. Langkah berikutnya (sekali, di Supabase proyek game):
  Authentication > Providers: aktifkan Google / Discord / GitHub (isi Client ID & Secret dari masing-masing provider).
  Authentication > URL Configuration: pastikan alamat game (mis. https://smartphone-empire.my.id/** ) ada di Redirect URLs.
Lalu commit + push, tunggu build, muat ulang paksa game.
MSG
