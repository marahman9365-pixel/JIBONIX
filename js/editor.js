(function () {
    const EDITOR_MODAL_ID = 'jibonix-data-editor-modal';

    function getUserContext() {
        if (window.firebase && firebase.auth && firebase.firestore) {
            const user = firebase.auth().currentUser;
            if (user) {
                return { uid: user.uid, db: firebase.firestore() };
            }
        }
        return null;
    }

    // Firestore থেকে পরিবারের সদস্যদের তালিকা আনা (সম্ভাব্য কালেকশন নাম চেকসহ)
    async function fetchMembersFromCloud() {
        const ctx = getUserContext();
        if (!ctx) return [];
        const candidates = ['members', 'familyMembers', 'profiles', 'family'];
        for (const col of candidates) {
            try {
                const snap = await ctx.db.collection('users').doc(ctx.uid).collection(col).get();
                if (!snap.empty) {
                    return snap.docs.map((d) => ({ id: d.id, _col: col, ...d.data() }));
                }
            } catch (e) {}
        }
        // যদি users/{uid} ডকুমেন্টের ভেতরে অ্যারে আকারে থাকে
        try {
            const userDoc = await ctx.db.collection('users').doc(ctx.uid).get();
            if (userDoc.exists) {
                const data = userDoc.data();
                for (const key of ['members', 'familyMembers', 'profiles']) {
                    if (Array.isArray(data[key]) && data[key].length) {
                        return data[key].map((item, idx) => ({
                            ...item,
                            id: item.id || String(idx),
                            _docArrayKey: key,
                            _arrayIndex: idx
                        }));
                    }
                }
            }
        } catch (e) {}
        return [];
    }

    // ড্যাশবোর্ডের প্রতিটি সদস্য কার্ড ও হেডারে এডিট বাটন যুক্ত করা
    function injectEditControls() {
        // ১. "পরিবারের সদস্যবৃন্দ" হেডারে একটি "সদস্য এডিট" বাটন যোগ করা
        const headings = document.querySelectorAll('h1, h2, h3, div, span');
        headings.forEach((el) => {
            if (
                el.innerText &&
                el.innerText.includes('পরিবারের সদস্যবৃন্দ') &&
                el.parentElement &&
                !el.parentElement.dataset.memberHeaderBound
            ) {
                const row = el.closest('div.flex') || el.parentElement;
                if (row && !row.querySelector('#jibonix-manage-members-btn')) {
                    el.parentElement.dataset.memberHeaderBound = 'true';
                    const btn = document.createElement('button');
                    btn.id = 'jibonix-manage-members-btn';
                    btn.type = 'button';
                    btn.className =
                        'ml-2 text-xs bg-amber-100 text-amber-800 border border-amber-300 font-bold px-2.5 py-1 rounded-lg hover:bg-amber-200';
                    btn.innerText = '✏️ এডিট করুন';
                    btn.onclick = (e) => {
                        e.stopPropagation();
                        openDataEditor('members');
                    };
                    row.appendChild(btn);
                }
            }
        });

        // ২. প্রতিটি সদস্য কার্ডের ডানপাশে ছোট পেন্সিল (✏️) আইকন যুক্ত করা
        const relationKeywords = ['Self', 'Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Other'];
        document.querySelectorAll('div, button').forEach((card) => {
            if (
                card.innerText &&
                relationKeywords.some((r) => card.innerText.includes(r)) &&
                card.offsetHeight > 45 &&
                card.offsetHeight < 130 &&
                card.offsetWidth > 110 &&
                card.offsetWidth < 360 &&
                !card.dataset.memberCardBound
            ) {
                card.dataset.memberCardBound = 'true';
                card.style.position = 'relative';

                const editBadge = document.createElement('button');
                editBadge.type = 'button';
                editBadge.title = 'তথ্য এডিট করুন';
                editBadge.className =
                    'absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center text-xs shadow-sm hover:bg-indigo-600 hover:text-white z-10';
                editBadge.innerText = '✏️';
                editBadge.onclick = (e) => {
                    e.stopPropagation();
                    const rawLines = card.innerText
                        .split('\n')
                        .map((s) => s.trim())
                        .filter((s) => s && s !== '✏️' && s.length > 1);
                    const guessedName = rawLines[0] || '';
                    openDataEditor('members', guessedName);
                };
                card.appendChild(editBadge);
            }
        });
    }

    function hideEditorOnly() {
        const modal = document.getElementById(EDITOR_MODAL_ID);
        if (modal) modal.classList.add('hidden');
    }

    function closeDataEditor() {
        if (window.history.state && window.history.state.jibonixEditorOpen) {
            window.history.back();
        } else {
            hideEditorOnly();
        }
    }

    window.addEventListener('popstate', () => {
        const modal = document.getElementById(EDITOR_MODAL_ID);
        if (modal && !modal.classList.contains('hidden')) {
            hideEditorOnly();
        }
    });

    let activeEditorTab = 'members';
    let preselectMemberName = '';

    async function openDataEditor(tab = 'members', targetName = '') {
        activeEditorTab = tab;
        preselectMemberName = targetName;

        let modal = document.getElementById(EDITOR_MODAL_ID);
        if (!modal) {
            modal = document.createElement('div');
            modal.id = EDITOR_MODAL_ID;
            modal.className = 'fixed inset-0 z-50 bg-slate-50 flex flex-col overflow-hidden font-sans';
            modal.innerHTML = `
                <div class="bg-slate-800 text-white px-4 py-3.5 flex items-center justify-between shadow">
                    <div class="flex items-center gap-2.5">
                        <button id="close-editor-btn" class="p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm font-bold">
                            ← ড্যাশবোর্ড
                        </button>
                        <div>
                            <h2 class="font-bold text-base leading-tight">তথ্য-উপাত্ত এডিট সেন্টার</h2>
                            <p class="text-[11px] text-slate-300">Edit Family Profiles & Medical Records</p>
                        </div>
                    </div>
                </div>

                <div class="grid grid-cols-2 bg-white border-b border-slate-200 text-xs sm:text-sm font-semibold">
                    <button id="ed-tab-members" class="py-3 text-indigo-700 border-b-2 border-indigo-700">
                        পরিবারের সদস্যবৃন্দ
                    </button>
                    <button id="ed-tab-medical" class="py-3 text-slate-500">
                        ডাক্তার ও প্রেসক্রিপশন
                    </button>
                </div>

                <div id="editor-content-area" class="flex-1 overflow-y-auto p-4 space-y-3">
                    <p class="text-center text-slate-400 text-sm py-8">তথ্য লোড হচ্ছে...</p>
                </div>
            `;
            document.body.appendChild(modal);

            document.getElementById('close-editor-btn').onclick = () => closeDataEditor();
            document.getElementById('ed-tab-members').onclick = () => {
                activeEditorTab = 'members';
                updateEditorTabs();
                renderEditorContent();
            };
            document.getElementById('ed-tab-medical').onclick = () => {
                activeEditorTab = 'medical';
                updateEditorTabs();
                renderEditorContent();
            };
        }

        if (!window.history.state || !window.history.state.jibonixEditorOpen) {
            window.history.pushState({ jibonixEditorOpen: true }, '', '#edit-data');
        }

        updateEditorTabs();
        modal.classList.remove('hidden');
        renderEditorContent();
    }

    function updateEditorTabs() {
        const t1 = document.getElementById('ed-tab-members');
        const t2 = document.getElementById('ed-tab-medical');
        if (activeEditorTab === 'members') {
            t1.className = 'py-3 text-indigo-700 border-b-2 border-indigo-700';
            t2.className = 'py-3 text-slate-500';
        } else {
            t2.className = 'py-3 text-indigo-700 border-b-2 border-indigo-700';
            t1.className = 'py-3 text-slate-500';
        }
    }

    async function renderEditorContent() {
        const container = document.getElementById('editor-content-area');
        container.innerHTML = '<p class="text-center text-slate-400 text-sm py-8">লোড হচ্ছে...</p>';

        if (activeEditorTab === 'members') {
            const members = await fetchMembersFromCloud();
            if (!members.length) {
                container.innerHTML = `
                    <div class="text-center py-10 bg-white rounded-2xl border border-slate-200 p-4">
                        <p class="text-sm text-slate-600 font-medium">কোনো সদস্যের প্রোফাইল পাওয়া যায়নি</p>
                        <p class="text-xs text-slate-400 mt-1">অনুগ্রহ করে ইন্টারনেট সংযোগ ও লগইন যাচাই করুন।</p>
                    </div>`;
                return;
            }

            container.innerHTML = members
                .map((m) => {
                    const nameVal = m.name || m.fullName || '';
                    const relVal = m.relation || m.relationship || 'Other';
                    const bloodVal = m.bloodGroup || m.blood || '';
                    const isHighlighted =
                        preselectMemberName &&
                        nameVal.startsWith(preselectMemberName.replace('...', '').trim());

                    return `
                    <div class="bg-white p-4 rounded-2xl border ${
                        isHighlighted ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200'
                    } shadow-sm space-y-3" data-member-box="${m.id}">
                        <div class="flex items-center justify-between">
                            <span class="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
                                প্রোফাইল আইডি: ${m.id.slice(0, 8)}...
                            </span>
                            <button type="button" data-del-id="${m.id}" data-col="${m._col || ''}" data-arr-key="${
                        m._docArrayKey || ''
                    }" data-arr-idx="${m._arrayIndex ?? ''}"
                                class="del-member-btn text-xs text-rose-600 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg font-semibold">
                                মুছুন
                            </button>
                        </div>

                        <div class="space-y-2">
                            <div>
                                <label class="block text-[11px] font-semibold text-slate-500 mb-1">সদস্যের পূর্ণ নাম</label>
                                <input type="text" class="ed-name w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 focus:outline-none focus:border-indigo-600"
                                    value="${nameVal.replace(/"/g, '&quot;')}" />
                            </div>

                            <div class="grid grid-cols-2 gap-2">
                                <div>
                                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">সম্পর্ক (Relation)</label>
                                    <select class="ed-rel w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs bg-white text-slate-700">
                                        ${['Self', 'Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Other']
                                            .map(
                                                (r) =>
                                                    `<option value="${r}" ${
                                                        relVal.toLowerCase() === r.toLowerCase() ? 'selected' : ''
                                                    }>${r}</option>`
                                            )
                                            .join('')}
                                    </select>
                                </div>
                                <div>
                                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">রক্তের গ্রুপ</label>
                                    <select class="ed-blood w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs bg-white text-slate-700">
                                        <option value="">নির্বাচন করুন</option>
                                        ${['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']
                                            .map(
                                                (b) =>
                                                    `<option value="${b}" ${
                                                        bloodVal === b ? 'selected' : ''
                                                    }>${b}</option>`
                                            )
                                            .join('')}
                                    </select>
                                </div>
                            </div>
                        </div>

                        <button type="button" data-save-id="${m.id}" data-col="${m._col || ''}" data-arr-key="${
                        m._docArrayKey || ''
                    }" data-arr-idx="${m._arrayIndex ?? ''}"
                            class="save-member-btn w-full bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold py-2.5 rounded-xl shadow">
                            পরিবর্তন সেভ করুন
                        </button>
                    </div>`;
                })
                .join('');

            bindMemberCardActions();
        } else {
            await renderMedicalRecordsEditor(container);
        }
    }

    function bindMemberCardActions() {
        const ctx = getUserContext();

        document.querySelectorAll('.save-member-btn').forEach((btn) => {
            btn.onclick = async () => {
                if (!ctx) return alert('অনুগ্রহ করে পুনরায় লগইন করুন।');
                const box = btn.closest('[data-member-box]');
                const newName = box.querySelector('.ed-name').value.trim();
                const newRel = box.querySelector('.ed-rel').value;
                const newBlood = box.querySelector('.ed-blood').value;

                if (!newName) return alert('নাম খালি রাখা যাবে না!');

                btn.innerText = 'সেভ হচ্ছে...';
                btn.disabled = true;

                const col = btn.dataset.col;
                const id = btn.dataset.saveId;
                const arrKey = btn.dataset.arrKey;
                const arrIdx = Number(btn.dataset.arrIdx);

                try {
                    if (col) {
                        await ctx.db
                            .collection('users')
                            .doc(ctx.uid)
                            .collection(col)
                            .doc(id)
                            .update({
                                name: newName,
                                relation: newRel,
                                bloodGroup: newBlood,
                                updatedAt: Date.now()
                            });
                    } else if (arrKey) {
                        const userRef = ctx.db.collection('users').doc(ctx.uid);
                        const snap = await userRef.get();
                        const arr = [...(snap.data()[arrKey] || [])];
                        if (arr[arrIdx]) {
                            arr[arrIdx] = { ...arr[arrIdx], name: newName, relation: newRel, bloodGroup: newBlood };
                            await userRef.update({ [arrKey]: arr });
                        }
                    }
                    btn.innerText = 'সেভ হয়েছে ✓';
                    btn.className =
                        'save-member-btn w-full bg-emerald-600 text-white text-xs font-bold py-2.5 rounded-xl shadow';
                    setTimeout(() => location.reload(), 700);
                } catch (err) {
                    alert('সেভ করতে সমস্যা হয়েছে: ' + err.message);
                    btn.innerText = 'পরিবর্তন সেভ করুন';
                    btn.disabled = false;
                }
            };
        });

        document.querySelectorAll('.del-member-btn').forEach((btn) => {
            btn.onclick = async () => {
                if (!confirm('আপনি কি নিশ্চিতভাবে এই সদস্যের প্রোফাইলটি মুছে ফেলতে চান?')) return;
                if (!ctx) return;

                const col = btn.dataset.col;
                const id = btn.dataset.delId;
                const arrKey = btn.dataset.arrKey;
                const arrIdx = Number(btn.dataset.arrIdx);

                try {
                    if (col) {
                        await ctx.db.collection('users').doc(ctx.uid).collection(col).doc(id).delete();
                    } else if (arrKey) {
                        const userRef = ctx.db.collection('users').doc(ctx.uid);
                        const snap = await userRef.get();
                        const arr = (snap.data()[arrKey] || []).filter((_, i) => i !== arrIdx);
                        await userRef.update({ [arrKey]: arr });
                    }
                    location.reload();
                } catch (err) {
                    alert('মুছতে সমস্যা হয়েছে: ' + err.message);
                }
            };
        });
    }

    async function renderMedicalRecordsEditor(container) {
        const ctx = getUserContext();
        if (!ctx) return;

        const medCollections = ['prescriptions', 'consultations', 'doctors', 'medicines', 'medicalRecords'];
        let records = [];

        for (const col of medCollections) {
            try {
                const snap = await ctx.db.collection('users').doc(ctx.uid).collection(col).get();
                snap.docs.forEach((d) => {
                    records.push({ id: d.id, _col: col, ...d.data() });
                });
            } catch (e) {}
        }

        if (!records.length) {
            container.innerHTML = `
                <div class="text-center py-10 bg-white rounded-2xl border border-slate-200 p-4">
                    <p class="text-sm text-slate-600 font-medium">এখনো কোনো ডাক্তার বা প্রেসক্রিপশনের রেকর্ড নেই</p>
                </div>`;
            return;
        }

        container.innerHTML = records
            .map((rec) => {
                const docName = rec.doctorName || rec.doctor || rec.title || '';
                const patient = rec.patientName || rec.memberName || '';
                const notes = rec.diagnosis || rec.notes || rec.medicine || '';

                return `
                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2.5" data-rec-box="${rec.id}">
                    <div class="flex justify-between items-center">
                        <span class="text-[11px] bg-teal-50 text-teal-800 px-2 py-0.5 rounded-full font-semibold">
                            ${patient || rec._col}
                        </span>
                        <button type="button" data-del-rec="${rec.id}" data-col="${rec._col}"
                            class="del-rec-btn text-xs text-rose-600 font-semibold">মুছুন</button>
                    </div>
                    <input type="text" class="rec-doc w-full border border-slate-300 rounded-xl px-3 py-1.5 text-sm font-semibold"
                        placeholder="ডাক্তারের নাম / শিরোনাম" value="${docName.replace(/"/g, '&quot;')}" />
                    <textarea rows="2" class="rec-notes w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                        placeholder="রোগের বিবরণ / ওষুধের নোট">${notes}</textarea>
                    <button type="button" data-save-rec="${rec.id}" data-col="${rec._col}"
                        class="save-rec-btn w-full bg-teal-700 text-white text-xs font-bold py-2 rounded-xl">
                        আপডেট সেভ করুন
                    </button>
                </div>`;
            })
            .join('');

        container.querySelectorAll('.save-rec-btn').forEach((btn) => {
            btn.onclick = async () => {
                const box = btn.closest('[data-rec-box]');
                const doctorName = box.querySelector('.rec-doc').value.trim();
                const notes = box.querySelector('.rec-notes').value.trim();
                await ctx.db
                    .collection('users')
                    .doc(ctx.uid)
                    .collection(btn.dataset.col)
                    .doc(btn.dataset.saveRec)
                    .update({ doctorName, title: doctorName, notes, diagnosis: notes });
                btn.innerText = 'আপডেট হয়েছে ✓';
                setTimeout(() => (btn.innerText = 'আপডেট সেভ করুন'), 1200);
            };
        });

        container.querySelectorAll('.del-rec-btn').forEach((btn) => {
            btn.onclick = async () => {
                if (!confirm('এই রেকর্ডটি মুছে ফেলতে চান?')) return;
                await ctx.db
                    .collection('users')
                    .doc(ctx.uid)
                    .collection(btn.dataset.col)
                    .doc(btn.dataset.delRec)
                    .delete();
                renderMedicalRecordsEditor(container);
            };
        });
    }

    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(injectEditControls, 700);
    });
    setInterval(injectEditControls, 1500);
})();
