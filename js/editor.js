import { auth, db } from './firebase-config.js';
import {
    collection,
    doc,
    getDocs,
    updateDoc,
    deleteDoc,
    query,
    orderBy,
    serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const EDITOR_MODAL_ID = 'jibonix-data-editor-modal';
let activeEditorTab = 'members';
let preselectMemberName = '';

function injectEditControls() {
    // ১. "পরিবারের সদস্যবৃন্দ" হেডারে শুধুমাত্র একবার "✏️ এডিট করুন" বাটন যুক্ত করা
    if (!document.getElementById('jibonix-manage-members-btn')) {
        document.querySelectorAll('h1, h2, h3, div, span').forEach((el) => {
            if (
                !document.getElementById('jibonix-manage-members-btn') &&
                el.innerText &&
                el.innerText.includes('পরিবারের সদস্যবৃন্দ') &&
                el.children.length === 0
            ) {
                const headerContainer = el.closest('div.flex') || el.parentElement;
                if (headerContainer) {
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
                    headerContainer.appendChild(btn);
                }
            }
        });
    }

    // ২. প্রতিটি সদস্য কার্ডের কোণায় পেন্সিল (✏️) বাটন যুক্ত করা
    const relationKeywords = ['Self', 'Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Other'];
    document.querySelectorAll('#family-members-list > div, #family-members-list > button, div, button').forEach((card) => {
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
    const user = auth.currentUser;

    if (!user) {
        container.innerHTML = `
            <div class="text-center py-10 bg-white rounded-2xl border border-slate-200 p-4">
                <p class="text-sm text-slate-600 font-medium">লগইন তথ্য পাওয়া যায়নি</p>
                <p class="text-xs text-slate-400 mt-1">অনুগ্রহ করে পেজটি রিলোড করে আবার চেষ্টা করুন।</p>
            </div>`;
        return;
    }

    container.innerHTML = '<p class="text-center text-slate-400 text-sm py-8">লোড হচ্ছে...</p>';

    if (activeEditorTab === 'members') {
        try {
            const q = query(collection(db, `workspaces/${user.uid}/family_members`), orderBy('createdAt', 'asc'));
            const snap = await getDocs(q);
            const members = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

            if (!members.length) {
                container.innerHTML = `
                    <div class="text-center py-10 bg-white rounded-2xl border border-slate-200 p-4">
                        <p class="text-sm text-slate-600 font-medium">কোনো সদস্যের প্রোফাইল পাওয়া যায়নি</p>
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
                                ${relVal} প্রোফাইল
                            </span>
                            <button type="button" data-del-id="${m.id}"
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

                        <button type="button" data-save-id="${m.id}"
                            class="save-member-btn w-full bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold py-2.5 rounded-xl shadow">
                            পরিবর্তন সেভ করুন
                        </button>
                    </div>`;
                })
                .join('');

            bindMemberActions(user.uid);
        } catch (err) {
            container.innerHTML = `<p class="text-center text-rose-500 text-xs py-6">তথ্য আনতে সমস্যা হয়েছে: ${err.message}</p>`;
        }
    } else {
        await renderMedicalRecordsEditor(container, user.uid);
    }
}

function bindMemberActions(uid) {
    document.querySelectorAll('.save-member-btn').forEach((btn) => {
        btn.onclick = async () => {
            const box = btn.closest('[data-member-box]');
            const newName = box.querySelector('.ed-name').value.trim();
            const newRel = box.querySelector('.ed-rel').value;
            const newBlood = box.querySelector('.ed-blood').value;

            if (!newName) return alert('নাম খালি রাখা যাবে না!');

            btn.innerText = 'সেভ হচ্ছে...';
            btn.disabled = true;

            try {
                const docRef = doc(db, `workspaces/${uid}/family_members`, btn.dataset.saveId);
                await updateDoc(docRef, {
                    name: newName,
                    relation: newRel,
                    bloodGroup: newBlood,
                    updatedAt: serverTimestamp()
                });
                btn.innerText = 'সেভ হয়েছে ✓';
                btn.className = 'save-member-btn w-full bg-emerald-600 text-white text-xs font-bold py-2.5 rounded-xl shadow';
                setTimeout(() => location.reload(), 600);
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
            try {
                await deleteDoc(doc(db, `workspaces/${uid}/family_members`, btn.dataset.delId));
                location.reload();
            } catch (err) {
                alert('মুছতে সমস্যা হয়েছে: ' + err.message);
            }
        };
    });
}

async function renderMedicalRecordsEditor(container, uid) {
    try {
        const q = query(collection(db, `workspaces/${uid}/medical_records`), orderBy('createdAt', 'desc'));
        const snap = await getDocs(q);
        const records = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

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
                const patient = rec.memberName || rec.patientName || 'সদস্য';
                const notes = rec.diagnosis || rec.notes || rec.prescription || '';

                return `
                <div class="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2.5" data-rec-box="${rec.id}">
                    <div class="flex justify-between items-center">
                        <span class="text-[11px] bg-teal-50 text-teal-800 px-2 py-0.5 rounded-full font-semibold">
                            ${patient}
                        </span>
                        <button type="button" data-del-rec="${rec.id}"
                            class="del-rec-btn text-xs text-rose-600 font-semibold">মুছুন</button>
                    </div>
                    <input type="text" class="rec-doc w-full border border-slate-300 rounded-xl px-3 py-1.5 text-sm font-semibold"
                        placeholder="ডাক্তারের নাম / শিরোনাম" value="${docName.replace(/"/g, '&quot;')}" />
                    <textarea rows="2" class="rec-notes w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                        placeholder="রোগের বিবরণ / ওষুধের নোট">${notes}</textarea>
                    <button type="button" data-save-rec="${rec.id}"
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
                await updateDoc(doc(db, `workspaces/${uid}/medical_records`, btn.dataset.saveRec), {
                    doctorName,
                    notes,
                    updatedAt: serverTimestamp()
                });
                btn.innerText = 'আপডেট হয়েছে ✓';
                setTimeout(() => (btn.innerText = 'আপডেট সেভ করুন'), 1200);
            };
        });

        container.querySelectorAll('.del-rec-btn').forEach((btn) => {
            btn.onclick = async () => {
                if (!confirm('এই রেকর্ডটি মুছে ফেলতে চান?')) return;
                await deleteDoc(doc(db, `workspaces/${uid}/medical_records`, btn.dataset.delRec));
                renderMedicalRecordsEditor(container, uid);
            };
        });
    } catch (err) {
        container.innerHTML = `<p class="text-center text-rose-500 text-xs py-6">মেডিকেল রেকর্ড লোড হয়নি: ${err.message}</p>`;
    }
}

setInterval(injectEditControls, 1200);

// প্রেসক্রিপশন কার্ডের ডিলিট বাটনের পাশে সরাসরি ✏️ এডিট বাটন যুক্ত করা
function injectPrescriptionCardEditButtons() {
    document.querySelectorAll('button').forEach((delBtn) => {
        const textOrHtml = (delBtn.innerText || '') + (delBtn.innerHTML || '');
        const card = delBtn.closest('div.bg-white, div.rounded-2xl, div.rounded-xl');
        if (
            card &&
            card.innerText &&
            card.innerText.includes('দেখানোর তারিখ:') &&
            card.innerText.includes('ওষুধের তালিকা:') &&
            !card.dataset.rxEditBound
        ) {
            card.dataset.rxEditBound = 'true';
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.title = 'প্রেসক্রিপশন এডিট করুন';
            editBtn.className =
                'mr-2 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold hover:bg-indigo-600 hover:text-white';
            editBtn.innerText = '✏️ এডিট';
            editBtn.onclick = (e) => {
                e.stopPropagation();
                openDataEditor('medical');
            };
            delBtn.parentElement.insertBefore(editBtn, delBtn);
        }
    });
}
setInterval(injectPrescriptionCardEditButtons, 1200);
