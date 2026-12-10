// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Live Sync, Offline Mutation Queue & Shared Record Helpers
// Extracted from auth.js for separation of concerns.
// ─────────────────────────────────────────────────────────────────────────────

if (typeof window !== 'undefined') {
    /** Resolves relative API endpoints against the active origin or port 5000 fallback. */
    window.sentinelGetApiUrl = function (path) {
        const base = (typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : 'http://localhost:5000';
        if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
            if (!window.location.port || window.location.port === '5000') return path;
        }
        return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
    };

    /** Excludes synthetic QA/test student records from live UI rosters. */
    window.sentinelIsTestStudent = function (st) {
        if (!st) return true;
        const id = String(st.id || '').toLowerCase();
        const stuId = String(st.studentId || st.student_id || st.studentNumber || '').toLowerCase();
        const name = String(st.name || '').trim().toLowerCase();
        return id === 'stu_test_01' || id === 'stu_1794342607079' || stuId === 'stu-test-2026' ||
            name === 'test student' || name === 'test' || name === 'automated test student';
    };

    /** Excludes synthetic QA/test incident entries from live UI feeds. */
    window.sentinelIsTestIncident = function (inc) {
        if (!inc) return true;
        const id = String(inc.id || '').toLowerCase();
        const stuId = String(inc.studentId || inc.student_id || '').toLowerCase();
        const stuName = String(inc.studentName || inc.student_name || '').trim().toLowerCase();
        const desc = String(inc.description || '').toLowerCase();
        return id.startsWith('inc_test_') || stuId === 'stu_test_01' || stuId === 'stu_1794342607079' ||
            stuName === 'test student' || stuName === 'automated test student' || stuName === 'test' || stuName === 'rarar' ||
            desc.includes('auditor bot');
    };

    /** Normalizes class/section strings (e.g. "Form 3-B", "3A", "L6A") into base Form labels ("Form 3", "Lower 6"). */
    window.sentinelNormalizeForm = function (rawForm) {
        const s = String(rawForm || '').trim();
        if (!s) return 'General';
        const formMatch = s.match(/form\s*(\d+)/i) || s.match(/^(\d+)[a-zA-Z-]*$/);
        if (formMatch) return `Form ${formMatch[1]}`;
        if (/^(lower\s*6|l6)/i.test(s)) return 'Lower 6';
        if (/^(upper\s*6|u6)/i.test(s)) return 'Upper 6';
        const stdMatch = s.match(/(?:standard|std)\s*(\d+)/i);
        if (stdMatch) return `Standard ${stdMatch[1]}`;
        return s;
    };

    /** Extracts a numeric timestamp (ms) from an incident for newest-first sorting. */
    window.sentinelGetIncidentTimeMs = function (inc) {
        if (!inc) return 0;
        const rawTs = inc.createdAt || inc.created_at;
        if (rawTs) {
            const parsed = Date.parse(rawTs);
            if (!Number.isNaN(parsed)) return parsed;
        }
        const idMatch = String(inc.id || '').match(/^inc_(\d{10,})/);
        if (idMatch) return Number(idMatch[1]);
        if (inc.date) {
            const dParsed = Date.parse(inc.date);
            if (!Number.isNaN(dParsed)) return dParsed;
        }
        return 0;
    };

    /** Returns a copy of incidents sorted newest-first. */
    window.sentinelSortIncidentsNewest = function (list) {
        return [...(Array.isArray(list) ? list : [])].sort((a, b) =>
            window.sentinelGetIncidentTimeMs(b) - window.sentinelGetIncidentTimeMs(a)
        );
    };

    function _readRecentBuffer(key) {
        try {
            if (typeof localStorage === 'undefined') return [];
            const raw = localStorage.getItem(key);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (_) {
            return [];
        }
    }

    function _writeRecentBuffer(key, item, idFields) {
        try {
            if (typeof localStorage === 'undefined' || !item) return;
            const list = _readRecentBuffer(key);
            const itemKey = idFields.map(f => item[f]).find(Boolean);
            const filtered = itemKey ? list.filter(x => !idFields.some(f => x[f] && x[f] === itemKey)) : list;
            filtered.unshift(item);
            localStorage.setItem(key, JSON.stringify(filtered.slice(0, 50)));
        } catch (_) {}
    }

    /** Caches a newly created/updated student in localStorage so other pages see it immediately. */
    window.sentinelCacheRecentStudent = function (stu) {
        _writeRecentBuffer('sentinel_recent_students', stu, ['id', 'studentNumber']);
    };

    window.sentinelGetRecentStudents = function () {
        return _readRecentBuffer('sentinel_recent_students').filter(s => !window.sentinelIsTestStudent(s));
    };

    /** Applies saved local status overrides (sentinel_inc_statuses) onto incident copies. */
    window.sentinelApplyIncidentStatuses = function (list) {
        const items = Array.isArray(list) ? list : [];
        let saved = {};
        try {
            if (typeof localStorage !== 'undefined') {
                saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}') || {};
            }
        } catch (_) {}
        return items.map(inc => {
            if (!inc) return inc;
            const ov = (inc.id && saved[inc.id]) || (inc.incidentId && saved[inc.incidentId]);
            if (ov && ov.status) {
                const incTs = Date.parse(inc.updatedAt || inc.updated_at || '') || 0;
                const ovTs = Date.parse(ov.updatedAt || '') || 0;
                if (ovTs && incTs > ovTs) return inc;
                return { ...inc, status: ov.status };
            }
            return inc;
        });
    };

    /** Updates an incident in localStorage sentinel_recent_incidents and status map. */
    window.sentinelUpdateCachedIncident = function (idOrCode, updates) {
        try {
            if (typeof localStorage === 'undefined' || !idOrCode || !updates) return;
            const keyStr = String(idOrCode);
            const list = _readRecentBuffer('sentinel_recent_incidents');
            let touched = false;
            const nextList = list.map(item => {
                if (item && (String(item.id || '') === keyStr || String(item.incidentId || '') === keyStr)) {
                    touched = true;
                    return { ...item, ...updates };
                }
                return item;
            });
            if (touched) localStorage.setItem('sentinel_recent_incidents', JSON.stringify(nextList));
            if (updates.status !== undefined) {
                const saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}') || {};
                saved[keyStr] = { status: updates.status, updatedAt: new Date().toISOString() };
                localStorage.setItem('sentinel_inc_statuses', JSON.stringify(saved));
            }
        } catch (_) {}
    };

    /** Removes a deleted incident from sentinel_recent_incidents and status overrides. */
    window.sentinelRemoveCachedIncident = function (idOrCode) {
        try {
            if (typeof localStorage === 'undefined' || !idOrCode) return;
            const keyStr = String(idOrCode);
            const list = _readRecentBuffer('sentinel_recent_incidents').filter(item =>
                !item || (String(item.id || '') !== keyStr && String(item.incidentId || '') !== keyStr)
            );
            localStorage.setItem('sentinel_recent_incidents', JSON.stringify(list));
            const saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}') || {};
            if (keyStr in saved) {
                delete saved[keyStr];
                localStorage.setItem('sentinel_inc_statuses', JSON.stringify(saved));
            }
        } catch (_) {}
    };

    /** Caches a newly logged incident in localStorage so Incident Reports & dashboards show it immediately. */
    window.sentinelCacheRecentIncident = function (inc) {
        _writeRecentBuffer('sentinel_recent_incidents', inc, ['id', 'incidentId']);
    };

    window.sentinelGetRecentIncidents = function () {
        const filtered = _readRecentBuffer('sentinel_recent_incidents').filter(i => !window.sentinelIsTestIncident(i));
        return window.sentinelApplyIncidentStatuses(filtered);
    };

    /** Fetches live students from API / Supabase, merged with recent local creations and seed records. */
    window.sentinelFetchLiveStudents = async function (schoolIdOpt) {
        let fetched = [];
        const endpoints = [window.sentinelGetApiUrl('/api/students'), 'http://localhost:5000/api/students'];
        if (typeof fetch === 'function') {
            for (const ep of endpoints) {
                try {
                    const res = await fetch(ep, { cache: 'no-store' });
                    if (res && res.ok) {
                        const data = await res.json();
                        if (Array.isArray(data) && data.length > 0) {
                            fetched = data;
                            break;
                        }
                    }
                } catch (_) {}
            }
            if (fetched.length === 0) {
                try {
                    const sbUrl = 'https://wrumedevccqkopguaxdi.supabase.co/rest/v1/students?select=*&order=name.asc';
                    const sbKey = 'sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH';
                    const res = await fetch(sbUrl, { cache: 'no-store', headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } });
                    if (res && res.ok) {
                        const rows = await res.json();
                        if (Array.isArray(rows) && rows.length > 0) {
                            fetched = rows.map(st => ({
                                id: st.id, studentId: st.student_number || st.id, studentNumber: st.student_number || st.id,
                                name: st.name, firstName: st.first_name, lastName: st.last_name,
                                classId: st.class_id, schoolId: st.school_id, school: st.school || '',
                                district: st.district || '', form: st.form, incidentCount: st.incident_count || 0,
                                triageLevel: st.triage_level || 0, attendance: st.attendance ?? 95, status: st.status || 'Active'
                            }));
                        }
                    }
                } catch (_) {}
            }
        }

        const recent = window.sentinelGetRecentStudents();
        const seed = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) ? window.SENTINEL_SEED_DATA.students : [];
        const merged = [];
        const seenKeys = new Set();
        // Order: live API/Supabase first, then recent local creations, then seed fallback
        [...fetched, ...recent, ...seed].forEach(s => {
            if (!s || window.sentinelIsTestStudent(s)) return;
            const kId = s.id ? `id:${String(s.id).toLowerCase()}` : '';
            const kNum = s.studentNumber ? `num:${String(s.studentNumber).toLowerCase()}` : '';
            const kName = s.name ? `name:${String(s.name).toLowerCase().trim()}` : '';
            if ((kId && seenKeys.has(kId)) || (kNum && seenKeys.has(kNum)) || (!kId && kName && seenKeys.has(kName))) return;
            if (kId) seenKeys.add(kId);
            if (kNum) seenKeys.add(kNum);
            if (kName) seenKeys.add(kName);
            merged.push(s);
        });

        if (schoolIdOpt) {
            return merged.filter(s => (s.schoolId || s.school_id) === schoolIdOpt);
        }
        return merged;
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// Local-First Offline PWA Registration & Auto-Sync Queue
// ─────────────────────────────────────────────────────────────────────────────
(function () {
    const QUEUE_KEY = 'sentinel_offline_queue';
    let serverOnline = false;
    let healthCheckInFlight = null;

    function getOfflineQueue() {
        try {
            const raw = localStorage.getItem(QUEUE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    }

    function updateSyncBadgeUI() {
        if (typeof document === 'undefined') return;
        const badge = document.getElementById('sentinelSyncBadge');
        if (!badge) return;
        const navOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        const online = navOnline && serverOnline;
        const qCount = getOfflineQueue().length;

        if (!online) {
            badge.style.background = '#fef2f2';
            badge.style.borderColor = '#fecaca';
            badge.style.color = '#991b1b';
            badge.textContent = qCount > 0 ? `Offline (${qCount} queued)` : 'Offline';
        } else if (qCount > 0) {
            badge.style.background = '#fefce8';
            badge.style.borderColor = '#fde68a';
            badge.style.color = '#92400e';
            badge.textContent = `Syncing (${qCount} pending)…`;
        } else {
            badge.style.background = '#f9fafb';
            badge.style.borderColor = '#d1d5db';
            badge.style.color = '#15803d';
            badge.textContent = 'Synced';
        }
    }

    async function checkServerHealth() {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            serverOnline = false;
            updateSyncBadgeUI();
            return false;
        }
        if (typeof fetch !== 'function') {
            serverOnline = false;
            updateSyncBadgeUI();
            return false;
        }
        if (healthCheckInFlight) return healthCheckInFlight;

        healthCheckInFlight = (async () => {
            const endpoints = ['http://localhost:5000/api/health'];
            if (typeof window !== 'undefined' && window.location && /^https?:$/i.test(window.location.protocol)) {
                endpoints.unshift('/api/health');
            }
            let reachable = false;
            for (const ep of endpoints) {
                try {
                    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
                    const res = await fetch(`${ep}?_t=${Date.now()}`, {
                        method: 'GET',
                        cache: 'no-store',
                        headers: { 'Accept': 'application/json' },
                        signal: ctrl ? ctrl.signal : undefined
                    });
                    if (timer) clearTimeout(timer);
                    if (res && res.ok) {
                        const ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
                        if (ct.includes('application/json')) {
                            const data = await res.json();
                            if (data && data.status === 'online') {
                                reachable = true;
                                break;
                            }
                        }
                    }
                } catch (_) {}
            }
            const wasOffline = !serverOnline;
            serverOnline = reachable;
            updateSyncBadgeUI();
            healthCheckInFlight = null;
            if (reachable && wasOffline && getOfflineQueue().length > 0) {
                window.flushSentinelOfflineQueue();
            }
            return reachable;
        })();

        return healthCheckInFlight;
    }

    if (typeof window !== 'undefined') {
        window.updateSentinelSyncBadge = updateSyncBadgeUI;
        window.checkSentinelServerHealth = checkServerHealth;
        window.isSentinelServerOnline = function () { return serverOnline; };

        // Push-Based Real-Time Sync (Supabase Realtime WebSocket + SSE + BroadcastChannel, Zero Polling)
        let syncChannel = null;
        try {
            if (typeof BroadcastChannel !== 'undefined') {
                syncChannel = new BroadcastChannel('sentinel_edu_sync');
            }
        } catch (_) {}

        const _syncSignatures = {};
        window.sentinelHasChanged = function (key, payload) {
            try {
                const str = JSON.stringify(payload);
                // Fast FNV-1a style hash + length so comparison is O(1) memory
                let hash = 2166136261;
                for (let i = 0; i < str.length; i++) {
                    hash ^= str.charCodeAt(i);
                    hash = Math.imul(hash, 16777619);
                }
                const sig = `${str.length}:${hash >>> 0}`;
                if (_syncSignatures[key] === sig) return false;
                _syncSignatures[key] = sig;
                return true;
            } catch (_) {
                return true;
            }
        };

        window.sentinelBroadcastUpdate = function (entityType, detail) {
            const payload = { type: entityType || 'all', ts: Date.now(), detail: detail || null };
            try { if (syncChannel) syncChannel.postMessage(payload); } catch (_) {}
            try { localStorage.setItem('sentinel_last_sync_event', JSON.stringify(payload)); } catch (_) {}
        };

        const _pushSubscribers = [];
        let _pushInitialized = false;
        let _pushDebounceTimer = null;

        function _notifyPushSubscribers(force, detail) {
            if (_pushDebounceTimer) clearTimeout(_pushDebounceTimer);
            _pushDebounceTimer = setTimeout(() => {
                _pushDebounceTimer = null;
                for (const sub of _pushSubscribers) {
                    sub(force, detail);
                }
            }, 250);
        }

        function _initPushListeners() {
            if (_pushInitialized) return;
            _pushInitialized = true;

            // 1. Same-browser cross-tab push
            if (syncChannel) {
                syncChannel.addEventListener('message', (e) => _notifyPushSubscribers(true, e.data));
            }
            window.addEventListener('storage', (e) => {
                if (e.key === 'sentinel_last_sync_event' || (e.key && e.key.startsWith('sentinel_'))) {
                    _notifyPushSubscribers(true, { key: e.key });
                }
            });

            // 2. Local Node Server SSE push (/api/events)
            let sseSource = null;
            const connectSse = () => {
                if (typeof EventSource === 'undefined' || sseSource) return;
                const origin = (window.location && window.location.port === '5000')
                    ? ''
                    : 'http://localhost:5000';
                try {
                    sseSource = new EventSource(`${origin}/api/events`);
                    sseSource.addEventListener('sync', (ev) => {
                        let detail = null;
                        try { detail = JSON.parse(ev.data); } catch (_) {}
                        _notifyPushSubscribers(false, detail);
                    });
                    sseSource.onerror = () => {
                        try { sseSource.close(); } catch (_) {}
                        sseSource = null;
                        setTimeout(connectSse, 8000);
                    };
                } catch (_) {
                    sseSource = null;
                }
            };
            connectSse();

            // 3. Direct Online Supabase Realtime WebSocket (independent per-table channels)
            const SUPA_WS_URL = 'wss://wrumedevccqkopguaxdi.supabase.co/realtime/v1/websocket?apikey=sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH&vsn=1.0.0';
            const watchedTables = ['students', 'incidents', 'classes', 'pbis_rewards', 'student_concerns', 'attendance_logs', 'interventions'];
            let ws = null;
            let hbTimer = null;
            let refCounter = 1;

            const connectSupabaseWs = () => {
                if (typeof WebSocket === 'undefined') return;
                try {
                    ws = new WebSocket(SUPA_WS_URL);
                    ws.onopen = () => {
                        watchedTables.forEach((table) => {
                            const joinMsg = {
                                topic: `realtime:${table}`,
                                event: 'phx_join',
                                payload: {
                                    config: {
                                        broadcast: { self: false },
                                        presence: { key: '' },
                                        postgres_changes: [{
                                            event: '*',
                                            schema: 'public',
                                            table
                                        }]
                                    }
                                },
                                ref: String(refCounter++)
                            };
                            ws.send(JSON.stringify(joinMsg));
                        });
                        if (hbTimer) clearInterval(hbTimer);
                        hbTimer = setInterval(() => {
                            if (ws && ws.readyState === WebSocket.OPEN) {
                                ws.send(JSON.stringify({
                                    topic: 'phoenix',
                                    event: 'heartbeat',
                                    payload: {},
                                    ref: String(refCounter++)
                                }));
                            }
                        }, 25000);
                    };
                    ws.onmessage = (ev) => {
                        try {
                            const msg = JSON.parse(ev.data);
                            if (msg && msg.event === 'postgres_changes') {
                                const table = msg.payload && msg.payload.data && msg.payload.data.table;
                                _notifyPushSubscribers(false, { source: 'supabase_realtime', table });
                            }
                        } catch (_) {}
                    };
                    ws.onclose = () => {
                        if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
                        ws = null;
                        setTimeout(connectSupabaseWs, 5000);
                    };
                    ws.onerror = () => {
                        try { ws.close(); } catch (_) {}
                    };
                } catch (_) {}
            };
            connectSupabaseWs();
        }

        window.sentinelOnLiveSync = function (callback) {
            if (typeof callback !== 'function') return;
            const isModalOpen = () => {
                if (typeof document === 'undefined') return false;
                return !!document.querySelector('.modal-overlay.is-active, .modal-backdrop.is-active, #createIncidentModal[style*="flex"], #editIncidentModal[style*="flex"]');
            };
            _pushSubscribers.push((force, detail) => {
                if (!force && isModalOpen()) return;
                try { callback(detail); } catch (_) {}
            });
            _initPushListeners();
        };

        // Drain any sync listeners registered before live-sync.js finished loading (e.g. engine.html)
        if (Array.isArray(window._pendingLiveSyncCallbacks) && window._pendingLiveSyncCallbacks.length > 0) {
            const queued = window._pendingLiveSyncCallbacks.splice(0);
            queued.forEach(entry => {
                const cb = Array.isArray(entry) ? entry[0] : entry;
                if (typeof cb === 'function') window.sentinelOnLiveSync(cb);
            });
        }
    }

    window.sentinelQueueOfflineMutation = function (endpoint, method, body) {
        try {
            const queue = getOfflineQueue();
            queue.push({ endpoint, method: method || 'POST', body, queuedAt: new Date().toISOString() });
            localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
            updateSyncBadgeUI();
        } catch (_) {}
    };

    window.flushSentinelOfflineQueue = async function () {
        if ((typeof navigator !== 'undefined' && !navigator.onLine) || !serverOnline) {
            updateSyncBadgeUI();
            return;
        }
        const queue = getOfflineQueue();
        if (!queue.length) {
            updateSyncBadgeUI();
            return;
        }
        const remaining = [];
        for (const item of queue) {
            try {
                const res = await fetch(item.endpoint, {
                    method: item.method || 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: item.body ? JSON.stringify(item.body) : undefined
                });
                if (!res.ok) remaining.push(item);
            } catch (_) {
                remaining.push(item);
                serverOnline = false;
            }
        }
        try {
            localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
        } catch (_) {}
        updateSyncBadgeUI();
    };


    function initLiveSyncDom() {
        if (typeof document === 'undefined') return;
        if (!document.querySelector('link[rel="manifest"]') && document.head) {
            const link = document.createElement('link');
            link.rel = 'manifest';
            link.href = 'manifest.json';
            document.head.appendChild(link);
        }
        if (typeof window !== 'undefined' && 'caches' in window) {
            caches.keys().then(keys => keys.forEach(k => {
                if (k !== 'sentinel-edu-v8') caches.delete(k);
            })).catch(() => {});
        }
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && /^https?:/.test(window.location.protocol)) {
            navigator.serviceWorker.register('sw.js').then(reg => {
                if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
            }).catch(() => {});
        }
        updateSyncBadgeUI();
        checkServerHealth();
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initLiveSyncDom);
        } else {
            initLiveSyncDom();
        }
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('online', () => {
            checkServerHealth();
        });
        window.addEventListener('offline', () => {
            serverOnline = false;
            updateSyncBadgeUI();
        });
        window.addEventListener('focus', () => {
            checkServerHealth();
        });
        if (typeof setInterval === 'function') {
            setInterval(checkServerHealth, 5000);
        }
    }
})();
