// FILE: src/ui/panels/OnboardingModal.js
// v2028.41 — [FIX STUCK] Menangani timeout koneksi. Mencegah layar "Checking cloud progress" macet selamanya.
import { Modal } from '../modal.js';
import { bus } from '../../core/EventBus.js';
import { DIFFICULTY } from '../../config/constants.js';
import { LanguageService, t } from '../../core/LanguageService.js';
import { ToastService } from '../../core/ToastService.js';
import { icon } from '../icons.js';
import { validateCompanyName } from '../../data/name-blocklist.data.js';
import { checkCompanyNameAvailable } from '../../services/cloud/CompanyNameCheck.js';
import { generateCompanyName, withNumericSuffix } from '../../data/random-company-names.data.js';
import { CloudService } from '../../services/CloudService.js';
import { SupabaseAdapter } from '../../services/cloud/SupabaseAdapter.js';
import { isCloudConfigured } from '../../services/cloud/supabase.config.js';
import { oauthButtonsHtml } from '../components/OAuthButtons.js';

const DIFF_INFO = {
    santai: { labelKey: 'onb.diff_santai', descKey: 'onb.diff_santai_desc' },
    normal: { labelKey: 'onb.diff_normal', descKey: 'onb.diff_normal_desc' },
    sulit:  { labelKey: 'onb.diff_sulit',  descKey: 'onb.diff_sulit_desc' }
};

const KNOWN_ERRORS = ['invalid_credentials', 'email_exists', 'email_not_confirmed', 'weak_password', 'rate_limit',
    'network', 'lib', 'not_configured', 'too_large', 'no_save', 'not_signed_in', 'db_setup', 'permission',
    'busy', 'conflict', 'unknown'];

const MONTHS = {
    id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
};

// [FIX] Waktu tunggu dikurangi jadi 6 detik agar pemain tidak bosan menunggu
const NET_TIMEOUT_MS = 6000; 

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

function _lang() {
    var l = 'en';
    try { l = LanguageService.getLang(); } catch (e) {}
    return MONTHS[l] ? l : 'en';
}

function _validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

function _errText(code) {
    var c = KNOWN_ERRORS.indexOf(code) >= 0 ? code : 'unknown';
    return t('cloud.err.' + c);
}

function _fmtGameDate(year, month) {
    if (!year) return '—';
    var m = MONTHS[_lang()][(month || 1) - 1] || '';
    return (m ? m + ' ' : '') + year;
}

function _fmtDateTime(v) {
    var d = new Date(v);
    if (!v || isNaN(d.getTime())) return '—';
    try { return d.toLocaleString(_lang() === 'id' ? 'id-ID' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (e) { return d.toISOString(); }
}

// [FIX] Pastikan promise tidak pernah "menggantung" atau melempar error tanpa tertangkap
function _withTimeout(promise, ms) {
    return Promise.race([
        promise,
        new Promise(function (resolve) {
            setTimeout(function () { resolve({ ok: false, code: 'timeout' }); }, ms || NET_TIMEOUT_MS);
        })
    ]).catch(function (err) {
        console.warn('[Onboarding] Network/Timeout Error:', err);
        return { ok: false, code: 'network' };
    });
}

function _failText(res) {
    return res && res.code === 'timeout' ? t('onb.auth.timeout') : _errText(res && res.code);
}

function _reasonToKey(reason) {
    switch (reason) {
        case 'empty':      return 'onb.name.error_empty';
        case 'too_short':  return 'onb.name.error_too_short';
        case 'too_long':   return 'onb.name.error_too_long';
        case 'competitor': return 'onb.name.error_competitor';
        case 'brand':      return 'onb.name.error_brand';
        case 'public_figure': return 'onb.name.error_public_figure';
        case 'profanity':  return 'onb.name.error_profanity';
        default:           return 'onb.name.error_profanity';
    }
}

// [FIX DISCORD] Baca hasil redirect OAuth dari URL SEBELUM klien Supabase membersihkannya.
// Dulu error dari provider (mis. "Database error saving new user", email Discord tidak terverifikasi)
// diabaikan sehingga pemain baru tertahan di layar login tanpa pesan apa pun.
function _readOAuthCallback() {
    var out = { isCallback: false, error: '' };
    try {
        var q = new URLSearchParams(location.search || '');
        var h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
        var err = q.get('error_description') || h.get('error_description') || q.get('error') || h.get('error') || '';
        if (err) { out.error = String(err).replace(/\+/g, ' ').slice(0, 160); out.isCallback = true; }
        else if (q.get('code') || h.get('access_token')) out.isCallback = true;
        if (out.isCallback && window.history && history.replaceState) {
            // Bersihkan parameter error supaya refresh tidak menampilkan error yang sama; code/token dibiarkan
            // untuk klien Supabase (ia membersihkannya sendiri setelah menukar sesi).
            if (out.error) history.replaceState(null, '', location.pathname);
        }
    } catch (e) {}
    return out;
}

function _ensureCloud() {
    try {
        if (!isCloudConfigured()) return false;
        if (!CloudService.isAvailable()) CloudService.registerAdapter(SupabaseAdapter);
        return CloudService.isAvailable();
    } catch (e) {
        console.warn('[Onboarding] Cloud tidak siap:', e);
        return false;
    }
}

// [FIX] Payload save valid = ada data objek dari game_saves.
function _hasCloudData(res) {
    return !!(res && res.ok && res.payload && res.payload.data && typeof res.payload.data === 'object');
}

function _isSignedIn() {
    return CloudService.getStatus() === 'connected' && !!CloudService.getUserId();
}

function _viewStart(cloudOk, form) {
    var signedIn = cloudOk && _isSignedIn();

    var account = signedIn
        ? '<div class="onb-account">' +
              '<span class="onb-account__icon">' + icon('cloud', 18) + '</span>' +
              '<div class="onb-account__txt">' +
                  '<div class="onb-account__label">' + esc(t('onb.auth.signed_as')) + '</div>' +
                  '<div class="onb-account__email">' + esc(CloudService.getEmail() || '') + '</div>' +
              '</div>' +
              '<button type="button" class="onb-link" data-onb-signout>' + esc(t('onb.auth.signout')) + '</button>' +
          '</div>'
        : '';

    var loginBtn = (cloudOk && !signedIn)
        ? '<button type="button" class="btn-secondary onb-login-btn" data-onb-login>' + icon('user', 16) + '<span>' + esc(t('onb.login')) + '</span></button>'
        : '';

    var hint = (cloudOk && !signedIn)
        ? '<div class="onb-hint">' + icon('cloud', 14) + '<span>' + esc(t('onb.login_hint')) + '</span></div>'
        : '';

    return '' +
        '<div class="onb-view" data-onb-view="start">' +
            '<div class="modal-title">' + esc(t('onb.title')) + '</div>' +
            '<div class="modal-sub">' + esc(t('onb.sub')) + '</div>' +
            account +
            '<label class="field-label" style="margin-top:' + (signedIn ? '12' : '0') + 'px;">' + esc(t('onb.name_label')) + '</label>' +
            '<input class="field-input" data-onb-name maxlength="24"' +
                ' placeholder="' + esc(t('onb.name_placeholder')) + '"' +
                ' autocomplete="off" autocapitalize="words" />' +
            '<div data-onb-error style="display:none;color:var(--danger);font-size:12px;margin-top:6px;line-height:1.4;"></div>' +
            '<label class="field-label" style="margin-top:12px;">' + esc(t('onb.diff_label')) + '</label>' +
            '<div class="diff-grid">' +
                Object.keys(DIFF_INFO).map(function (k) {
                    var info = DIFF_INFO[k];
                    return '<button type="button" class="diff-btn ' + (k === form.diff ? 'active' : '') + '" data-onb-diff="' + k + '">' +
                        '<div class="diff-label">' + esc(t(info.labelKey)) + '</div>' +
                        '<div class="diff-desc">' + esc(t(info.descKey)) + '</div>' +
                    '</button>';
                }).join('') +
            '</div>' +
            '<div class="onb-actions">' +
                '<button type="button" class="btn-primary" data-onb-submit>' + esc(t('onb.submit')) + '</button>' +
                loginBtn +
            '</div>' +
            hint +
        '</div>';
}

function _oauthButtons() { return oauthButtonsHtml('data-onb-oauth'); }

function _viewAuth(auth) {
    var isReg = auth.mode === 'register';
    return '' +
        '<div class="onb-view" data-onb-view="auth">' +
            '<button type="button" class="onb-back" data-onb-back>' + icon('arrowLeft', 16) + '<span>' + esc(t('onb.auth.back')) + '</span></button>' +
            '<div class="modal-title">' + esc(t(isReg ? 'onb.auth.title_register' : 'onb.auth.title_login')) + '</div>' +
            '<div class="modal-sub">' + esc(t(isReg ? 'onb.auth.sub_register' : 'onb.auth.sub_login')) + '</div>' +
            '<div class="onb-seg" role="tablist">' +
                '<button type="button" role="tab" class="' + (isReg ? '' : 'active') + '" data-onb-tab="login">' + esc(t('cloud.auth.tab_login')) + '</button>' +
                '<button type="button" role="tab" class="' + (isReg ? 'active' : '') + '" data-onb-tab="register">' + esc(t('cloud.auth.tab_register')) + '</button>' +
            '</div>' +
            _oauthButtons() +
            '<div class="onb-or" aria-hidden="true"><span>' + esc(t('onb.auth.or')) + '</span></div>' +
            '<form data-onb-authform novalidate>' +
                '<label class="field-label">' + esc(t('cloud.auth.email')) + '</label>' +
                '<input class="field-input" type="email" data-onb-email name="email" autocomplete="email" inputmode="email"' +
                    ' autocapitalize="off" spellcheck="false" placeholder="' + esc(t('onb.auth.email_ph')) + '" />' +
                '<label class="field-label" style="margin-top:10px;">' + esc(t('cloud.auth.password')) + '</label>' +
                '<div class="onb-passwrap">' +
                    '<input class="field-input" type="password" data-onb-pass name="password"' +
                        ' autocomplete="' + (isReg ? 'new-password' : 'current-password') + '"' +
                        ' placeholder="' + esc(t('onb.auth.pass_ph')) + '" />' +
                    '<button type="button" class="onb-eye" data-onb-eye aria-label="' + esc(t('onb.auth.show_pass')) + '">' + icon('eye', 18) + '</button>' +
                '</div>' +
                '<div class="onb-msg" data-onb-msg style="display:none;" role="alert"></div>' +
                (isReg ? '' : '<button type="button" class="onb-link onb-forgot" data-onb-forgot>' + esc(t('cloud.auth.forgot')) + '</button>') +
                '<button type="submit" class="btn-primary onb-wide" data-onb-authsubmit>' + esc(t(isReg ? 'cloud.auth.tab_register' : 'cloud.auth.tab_login')) + '</button>' +
            '</form>' +
            '<button type="button" class="onb-link onb-switch" data-onb-tab="' + (isReg ? 'login' : 'register') + '">' +
                esc(t(isReg ? 'onb.auth.to_login' : 'onb.auth.to_register')) + '</button>' +
        '</div>';
}

function _viewChecking() {
    return '' +
        '<div class="onb-view onb-center" data-onb-view="checking">' +
            '<div class="onb-spin" aria-hidden="true"></div>' +
            '<div class="modal-sub" style="margin:12px 0 0;">' + esc(t('onb.auth.checking')) + '</div>' +
        '</div>';
}

function _viewFound(row) {
    return '' +
        '<div class="onb-view" data-onb-view="found">' +
            '<div class="modal-title">' + esc(t('onb.cloud.found_title')) + '</div>' +
            '<div class="modal-sub">' + esc(t('onb.cloud.found_sub')) + '</div>' +
            '<div class="onb-save">' +
                '<span class="onb-save__icon">' + icon('cloud', 20) + '</span>' +
                '<div class="onb-save__txt">' +
                    '<div class="onb-save__name">' + esc(row.company_name || '—') + '</div>' +
                    '<div class="onb-save__meta">' + esc(_fmtGameDate(row.game_year, row.game_month)) + '</div>' +
                    '<div class="onb-save__meta">' + esc(t('onb.cloud.updated', { value: _fmtDateTime(row.updated_at) })) + '</div>' +
                '</div>' +
            '</div>' +
            '<div class="onb-msg" data-onb-msg style="display:none;" role="alert"></div>' +
            '<button type="button" class="btn-primary onb-wide" data-onb-continue>' + esc(t('onb.cloud.continue')) + '</button>' +
            '<button type="button" class="btn-secondary onb-wide" data-onb-new style="margin-top:8px;">' + esc(t('onb.cloud.new')) + '</button>' +
            '<div class="onb-hint" style="margin-top:10px;">' + icon('info', 14) + '<span>' + esc(t('onb.cloud.new_warn')) + '</span></div>' +
        '</div>';
}

export function showOnboarding() {
    return new Promise(function (resolve) {
        var oauthCb = _readOAuthCallback();   // [FIX DISCORD] hasil redirect OAuth (dibaca sebelum URL dibersihkan)
        var cloudOk = _ensureCloud();
        var form = { name: '', diff: DIFFICULTY.normal };
        var auth = { mode: 'login', email: '', busy: false, notice: '' };
        var foundRow = null;
        var current = 'start';
        var finished = false;

        Modal.open('onboarding', '<div data-onb-host></div>', { dismissible: false });

        var root = document.querySelector('[data-modal-id="onboarding"]');
        var host = root.querySelector('[data-onb-host]');

        function $(sel) { return host.querySelector(sel); }

        function render(view) {
            current = view;
            if (view === 'auth') host.innerHTML = _viewAuth(auth);
            else if (view === 'checking') host.innerHTML = _viewChecking();
            else if (view === 'found') host.innerHTML = _viewFound(foundRow || {});
            else host.innerHTML = _viewStart(cloudOk, form);

            if (view === 'start') {
                $('[data-onb-name]').value = form.name;
            } else if (view === 'auth') {
                $('[data-onb-email]').value = auth.email;
                if (auth.notice) { _msg(auth.notice, 'ok'); auth.notice = ''; }
                setTimeout(function () {
                    var el = $(auth.email ? '[data-onb-pass]' : '[data-onb-email]');
                    if (el) el.focus();
                }, 60);
            }
        }

        function _msg(text, kind) {
            var el = $('[data-onb-msg]');
            if (!el) return;
            el.style.display = 'block';
            el.style.color = kind === 'ok' ? 'var(--success)' : 'var(--danger)';
            el.textContent = text;
        }

        function _clearNameError() {
            var errorEl = $('[data-onb-error]');
            var nameInput = $('[data-onb-name]');
            if (!errorEl || !nameInput) return;
            errorEl.style.display = 'none';
            errorEl.textContent = '';
            nameInput.style.borderColor = '';
        }

        function _showNameError(reasonKey) {
            var errorEl = $('[data-onb-error]');
            var nameInput = $('[data-onb-name]');
            if (!errorEl || !nameInput) return;
            errorEl.textContent = t(reasonKey);
            errorEl.style.display = 'block';
            nameInput.style.borderColor = 'var(--danger)';
        }

        function _setAuthBusy(b) {
            auth.busy = b;
            var btn = $('[data-onb-authsubmit]');
            if (btn) {
                btn.disabled = b;
                btn.textContent = b ? t('cloud.auth.working')
                    : t(auth.mode === 'register' ? 'cloud.auth.tab_register' : 'cloud.auth.tab_login');
            }
        }

        function _finish(result) {
            if (finished) return;
            finished = true;
            Modal.close('onboarding', true);
            bus.emit('onboarding:done', result);
            resolve(result);
        }

        async function doAuth() {
            if (auth.busy) return;
            var emailEl = $('[data-onb-email]');
            var passEl = $('[data-onb-pass]');
            var email = emailEl.value.trim();
            var pass = passEl.value;
            auth.email = email;

            if (!_validEmail(email)) { _msg(t('cloud.auth.need_email'), 'err'); emailEl.focus(); return; }
            if (pass.length < 6) { _msg(t('cloud.auth.need_password'), 'err'); passEl.focus(); return; }

            _setAuthBusy(true);
            var res = await _withTimeout(auth.mode === 'register'
                ? CloudService.signUp(email, pass)
                : CloudService.signIn(email, pass));
            
            if (finished || current !== 'auth') return;
            _setAuthBusy(false);

            if (!res.ok) { _msg(_failText(res), 'err'); return; }

            if (auth.mode === 'register' && res.needsConfirm) {
                auth.mode = 'login';
                auth.notice = t('onb.auth.confirm_sent');
                render('auth');
                return;
            }
            await afterSignedIn();
        }

        var _afterBusy = false;
        async function afterSignedIn() {
            // [FIX DISCORD] Cegah dua pemeriksaan berjalan bersamaan (jalur sesi tersimpan + pemulihan OAuth),
            // yang bisa saling menimpa tampilan dan melempar pemain kembali ke layar login.
            if (_afterBusy || finished) return;
            _afterBusy = true;
            render('checking');
            try {
                await _afterSignedInInner();
            } catch (err) {
                // [FIX] Jika ada error di tengah jalan, jangan biarkan layar "Memeriksa progres cloud" menggantung.
                console.error('[Onboarding] afterSignedIn gagal:', err);
                if (finished) return;
                ToastService.error(t('cloud.err.unknown'));
                render('start');
            } finally {
                _afterBusy = false;
            }
        }

        function _showFoundFromPayload(payload, slot) {
            var dd = payload.data;
            var tm = dd.time || {};
            foundRow = {
                slot: slot, company_name: dd.companyName || '',
                game_year: tm.currentYear || null, game_month: tm.currentMonth || null,
                updated_at: payload.updatedAt || null
            };
            render('found');
            doContinue();
        }

        async function _afterSignedInInner() {
            var slot = CloudService.getSlot();
            var list = await _withTimeout(CloudService.listSavesStrict(), 8000);
            if (finished) return;
            // [FIX DISCORD] Akun baru sering kena permintaan pertama yang lambat (cold start / token baru).
            // Coba sekali lagi sebelum menyerah dan melempar pemain ke layar login.
            if (!list || !list.ok) {
                list = await _withTimeout(CloudService.listSavesStrict(), 10000);
                if (finished) return;
            }

            if (!list || !list.ok) {
                ToastService.error(t('cloud.err.network') || 'Koneksi ke server gagal. Coba lagi.');
                render('auth');
                return;
            }

            var row = (list.rows || []).find(function (r) { return r.slot === slot; }) || null;
            ToastService.success(t('cloud.auth.signed_in'));
            if (row) {
                // Akun punya progres cloud -> muat & masuk game.
                foundRow = row;
                render('found');
                doContinue();
                return;
            }

            // Daftar save (save_heads) kosong/terlambat: cek langsung ke tabel save.
            var direct = await _withTimeout(CloudService.downloadSave(slot), 8000);
            if (finished) return;
            if (_hasCloudData(direct)) { _showFoundFromPayload(direct.payload, slot); return; }
            if (direct && !direct.ok && direct.code !== 'no_save') {
                console.warn('[Onboarding] cek save cloud gagal:', direct.code);
                ToastService.error(t('onb.cloud.load_fail'));
                render('auth');
                _msg(t('onb.cloud.load_fail'), 'err');
                return;
            }

            // [FIX] Tidak ada save terlihat. Token basi membuat RLS diam-diam mengembalikan 0 baris
            // (tanpa error), sehingga akun lama terlihat seperti akun baru. Verifikasi sesi ke server
            // lalu coba sekali lagi sebelum menganggap akun ini baru.
            console.info('[Onboarding] Save tidak terlihat; memverifikasi sesi...');
            var verified = await _withTimeout(CloudService.restoreSession(), 6000);
            if (finished) return;
            if (!(verified && verified.ok)) {
                console.warn('[Onboarding] Sesi tidak sah di server:', verified && verified.code);
                render('auth');
                _msg(_errText('not_signed_in'), 'err');
                return;
            }

            var again = await _withTimeout(CloudService.downloadSave(slot), 8000);
            if (finished) return;
            if (_hasCloudData(again)) { _showFoundFromPayload(again.payload, slot); return; }
            if (again && !again.ok && again.code !== 'no_save') {
                console.warn('[Onboarding] cek ulang save cloud gagal:', again.code);
                render('auth');
                _msg(t('onb.cloud.load_fail'), 'err');
                return;
            }

            console.info('[Onboarding] Sesi valid, tidak ada save di cloud: akun baru -> mulai otomatis.');
            await _autoStartNewAccount();
        }

        // Akun baru (mis. baru konfirmasi email): langsung masuk game dengan nama acak + kesulitan Normal.
        // Nama bisa diganti nanti lewat pengaturan. Bila gagal, tampilkan form setup biasa.
        async function _autoStartNewAccount() {
            try {
                var name = '';
                for (var i = 0; i < 6; i++) {
                    var cand = generateCompanyName();
                    var av = await _withTimeout(checkCompanyNameAvailable(cand), 4000);
                    if (finished) return;
                    if (av !== false) { name = cand; break; }
                }
                if (!name) name = withNumericSuffix(generateCompanyName());
                ToastService.success(t('onb.auto.welcome', { name: name }));
                _finish({ companyName: name, difficulty: DIFFICULTY.normal, autoCreated: true });
            } catch (err) {
                console.warn('[Onboarding] Auto-start gagal, pakai form manual:', err);
                if (!finished) render('start');
            }
        }

        var _loadingCloud = false;
        async function doContinue() {
            if (_loadingCloud) return;
            _loadingCloud = true;
            var btn = $('[data-onb-continue]');
            var other = $('[data-onb-new]');
            if (btn) { btn.disabled = true; btn.textContent = t('onb.cloud.loading'); }
            if (other) other.disabled = true;

            var res = await _withTimeout(CloudService.downloadSave(CloudService.getSlot()), 8000);
            var data = res && res.ok && res.payload && res.payload.data;
            _loadingCloud = false;
            if (finished) return;

            if (!data || typeof data !== 'object') {
                if (btn) { btn.disabled = false; btn.textContent = t('onb.cloud.continue'); }
                if (other) other.disabled = false;
                _msg(res && res.ok === false && res.code !== 'timeout' ? _errText(res.code) : t('onb.cloud.load_fail'), 'err');
                return;
            }
            _finish({
                companyName: data.companyName || (foundRow && foundRow.company_name) || '',
                difficulty: data.difficulty || form.diff,
                cloudData: data,
                fromCloud: true
            });
        }

        var _checking = false;
        async function doSubmit() {
            if (_checking) return;
            var nameInput = $('[data-onb-name]');
            var submitBtn = $('[data-onb-submit]');
            var result = validateCompanyName(nameInput.value);

            if (!result.ok) {
                _showNameError(_reasonToKey(result.reason));
                nameInput.focus();
                return;
            }

            var finalName = nameInput.value.trim();

            _checking = true;
            var origLabel = submitBtn.textContent;
            submitBtn.disabled = true;
            submitBtn.textContent = t('onb.name.checking');
            
            var available = await _withTimeout(checkCompanyNameAvailable(finalName), 4000);
            
            _checking = false;
            if (finished) return;
            submitBtn.disabled = false;
            submitBtn.textContent = origLabel;
            
            if (available === false) {
                _showNameError('onb.name.error_taken');
                nameInput.focus();
                return;
            }

            _finish({ companyName: finalName, difficulty: form.diff });
        }

        root.addEventListener('click', async function (e) {
            var el;

            if ((el = e.target.closest('[data-onb-diff]'))) {
                form.diff = el.dataset.onbDiff;
                root.querySelectorAll('[data-onb-diff]').forEach(function (b) { b.classList.remove('active'); });
                el.classList.add('active');
                return;
            }
            if (e.target.closest('[data-onb-submit]')) { doSubmit(); return; }

            if (e.target.closest('[data-onb-login]')) {
                form.name = ($('[data-onb-name]') || {}).value || form.name;
                auth.mode = 'login';
                render('auth');
                return;
            }
            if (e.target.closest('[data-onb-back]')) { render('start'); return; }

            if ((el = e.target.closest('[data-onb-tab]'))) {
                if (auth.busy) return;
                var emailEl = $('[data-onb-email]');
                if (emailEl) auth.email = emailEl.value.trim();
                auth.mode = el.dataset.onbTab === 'register' ? 'register' : 'login';
                render('auth');
                return;
            }

            if (e.target.closest('[data-onb-eye]')) {
                var passEl = $('[data-onb-pass]');
                var eye = e.target.closest('[data-onb-eye]');
                var show = passEl.type === 'password';
                passEl.type = show ? 'text' : 'password';
                eye.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
                eye.setAttribute('aria-label', t(show ? 'onb.auth.hide_pass' : 'onb.auth.show_pass'));
                passEl.focus();
                return;
            }

            if (e.target.closest('[data-onb-forgot]')) {
                var mail = $('[data-onb-email]').value.trim();
                auth.email = mail;
                if (!_validEmail(mail)) { _msg(t('cloud.auth.need_email_reset'), 'err'); $('[data-onb-email]').focus(); return; }
                var r = await _withTimeout(CloudService.resetPassword(mail), 5000);
                if (current !== 'auth') return;
                if (r && r.ok) _msg(t('cloud.auth.reset_sent'), 'ok'); else _msg(_failText(r), 'err');
                return;
            }

            if ((el = e.target.closest('[data-onb-oauth]'))) {
                if (auth.busy || el.disabled) return;
                // Login sosial (Google / Discord / GitHub): browser dialihkan ke provider lalu kembali ke halaman ini;
                // sesi dipulihkan oleh pemeriksaan di bawah (restoreSession), lalu alurnya sama dengan login email:
                // cek save cloud, dan bila akun baru -> otomatis masuk game dengan nama perusahaan acak.
                var prov = el.getAttribute('data-onb-oauth');
                var allBtns = host.querySelectorAll('[data-onb-oauth]');
                allBtns.forEach(function (b) { b.disabled = true; });
                var lbl = el.querySelector('span'), lblAwal = lbl ? lbl.textContent : '';
                if (lbl) lbl.textContent = t('onb.auth.redirecting', { provider: prov.charAt(0).toUpperCase() + prov.slice(1) });
                var gr = await _withTimeout(CloudService.signInWithProvider(prov), 15000);
                if (finished || current !== 'auth') return;
                var _reset = function () { allBtns.forEach(function (b) { if (b.isConnected) b.disabled = false; }); if (lbl && el.isConnected) lbl.textContent = lblAwal; };
                if (gr && gr.ok) {
                    // Halaman sedang pindah ke provider. Bila pengguna menekan Back (halaman dipulihkan dari cache), tombol aktif lagi.
                    setTimeout(function () { if (!finished) _reset(); }, 10000);
                    return;
                }
                console.warn('[Onboarding] Login ' + prov + ' gagal:', gr && (gr.code || gr.reason), gr && gr.reason);
                _reset();
                _msg(t('onb.auth.oauth_fail', { provider: prov.charAt(0).toUpperCase() + prov.slice(1) }), 'err');
                return;
            }

            if (e.target.closest('[data-onb-signout]')) {
                var so = e.target.closest('[data-onb-signout]');
                so.disabled = true;
                form.name = ($('[data-onb-name]') || {}).value || form.name;
                await CloudService.signOut();
                if (!finished) render('start');
                return;
            }

            if (e.target.closest('[data-onb-continue]')) { doContinue(); return; }
            if (e.target.closest('[data-onb-new]')) { render('start'); return; }
        });

        root.addEventListener('submit', function (e) {
            if (e.target.closest('[data-onb-authform]')) {
                e.preventDefault();
                doAuth();
            }
        });

        root.addEventListener('input', function (e) {
            if (e.target.matches('[data-onb-name]')) {
                form.name = e.target.value;
                _clearNameError();
            } else if (e.target.matches('[data-onb-email], [data-onb-pass]')) {
                var m = $('[data-onb-msg]');
                if (m) { m.style.display = 'none'; m.textContent = ''; }
            }
        });

        root.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && e.target.matches('[data-onb-name]')) {
                e.preventDefault();
                doSubmit();
            }
        });

        root.addEventListener('focusout', function (e) {
            if (!e.target.matches || !e.target.matches('[data-onb-name]')) return;
            var name = e.target.value.trim();
            if (!name) return;
            var result = validateCompanyName(name);
            if (!result.ok) { _showNameError(_reasonToKey(result.reason)); return; }
            
            checkCompanyNameAvailable(name).then(function (av) {
                var cur = $('[data-onb-name]');
                if (av === false && cur && cur.value.trim() === name) _showNameError('onb.name.error_taken');
            });
        });

        render('start');

        // [FIX DISCORD] Kembali dari provider OAuth dengan error: tampilkan alasannya di layar login.
        if (oauthCb.error) {
            auth.mode = 'login';
            render('auth');
            _msg(t('onb.auth.oauth_error', { detail: oauthCb.error }), 'err');
            return;
        }

        // [FIX] Sudah login saat layar ini dibuka (sesi tersimpan / baru login): cek progres cloud sekarang.
        // Dulu hanya dicek pada alur login manual atau pemulihan sesi, sehingga form "perusahaan baru" muncul
        // meski akun sudah punya save.
        if (cloudOk && _isSignedIn()) {
            afterSignedIn().catch(function () { if (!finished && current === 'checking') render('start'); });
        } else if (cloudOk && (oauthCb.isCallback ||
                (typeof SupabaseAdapter.hasStoredSession === 'function' && SupabaseAdapter.hasStoredSession()))) {
            // [FIX DISCORD] Baru kembali dari OAuth: langsung tampilkan "memeriksa" (bukan form login), beri waktu
            // cukup untuk pertukaran kode -> sesi, dan JANGAN diam bila gagal.
            var fromOAuth = oauthCb.isCallback;
            if (fromOAuth) render('checking');
            _withTimeout(CloudService.restoreSession(), fromOAuth ? 15000 : 8000).then(function (r) {
                if (finished) return;
                if (r && r.ok) {
                    if (current === 'start' || current === 'checking') afterSignedIn();
                    return;
                }
                if (fromOAuth && (current === 'checking' || current === 'start')) {
                    auth.mode = 'login';
                    render('auth');
                    _msg(r && r.code === 'timeout' ? t('onb.auth.timeout') : t('onb.auth.oauth_nosession'), 'err');
                }
            }).catch(function () { if (!finished && current === 'checking') render('start'); });
        }
    });
    }
