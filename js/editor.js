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
let highlightRecordId = '';

function injectEditControls() {
    // ১. "পরিবারের সদস্যবৃন্দ" হেডারে "✏️ এডিট করুন" বাটন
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

    // ২. প্রতিটি সদস্য কার্ডের কোণায় পেন্সিল (✏️) বাটন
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

    // ৩. প্রতিটি প্রেসক্রিপশন কার্ডের ডিলিট বাটনের পাশে এবং ওষুধের তালিকার নিচে বাটন যুক্ত করা
    document.querySelectorAll('[data-id]').forEach((delBtn) => {
        const card = delBtn.closest('div.bg-white, div.rounded-2xl, div.rounded-xl, div.shadow-sm');
        if (
            card &&
            card.innerText &&
            card.innerText.includes('ওষুধের তালিকা:') &&
            !card.dataset.rxEditBound
        ) {
            card.dataset.rxEditBound = 'true';
            const recId = delBtn.getAttribute('data-id') || '';

            // ডিলিট বাটনের ঠিক বাম পাশে ✏️ এডিট বাটন
            const topEditBtn = document.createElement('button');
            topEditBtn.type = 'button';
            topEditBtn.className =
                'mr-2 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold hover:bg-indigo-600 hover:text-white';
            topEditBtn.innerText = '✏️ এডিট';
            topEditBtn.onclick = (e) => {
                e.stopPropagation();
                openDataEditor('medical', '', recId);
            };
            delBtn.parentElement.insertBefore(topEditBtn, delBtn);

            // ওষুধের বক্সের নিচে "+ আরও ওষুধ যোগ / প্রেসক্রিপশন এডিট" বাটন
            const medBox = Array.from(card.querySelectorAll('div')).find(
                (d) => d.innerText && d.innerText.includes('ওষুধের তালিকা:') && d.children.length <= 4
            );
            if (medBox) {
                const addMedBtn = document.createElement('button');
                addMedBtn.type = 'button';
                addMedBtn.className =
                    'mt-2.5 w-full flex items-center justify-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2 px-3 rounded-lg shadow-sm';
                addMedBtn.innerText = '+ আরও ওষুধ যোগ / প্রেসক্রিপশন এডিট';
                addMedBtn.onclick = (e) => {
                    e.stopPropagation();
                    openDataEditor('medical', '', recId);
                };
                medBox.appendChild(addMedBtn);
            }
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

async function openDataEditor(tab = 'members', targetName = '', targetRecId = '') {
    activeEditorTab = tab;
    preselectMemberName = targetName;
    highlightRecordId = targetRecId;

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
                        <p class="text-[11px] text-slate-300">Edit Family Profiles & All Medicines</p>
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-2 bg-white border-b border-slate-200 text-xs sm:text-sm font-semibold">
                <button id="ed-tab-members" class="py-3 text-indigo-700 border-b-2 border-indigo-700">
                    পরিবারের সদস্যবৃন্দ
                </button>
                <button id="ed-tab-medical" class="py-3 text-slate-500">
                    ডাক্তার ও সব ওষুধ
                </button>
            </div>

            <div id="editor-content-area" class="flex-1 overflow-y-auto p-4 space-y-4 pb-20">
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
        container.innerHTML = `<p class="text-center text-slate-500 text-sm py-8">অনুগ্রহ করে পেজটি রিলোড করুন।</p>`;
        return;
    }

    container.innerHTML = '<p class="text-center text-slate-400 text-sm py-8">লোড হচ্ছে...</p>';

    if (activeEditorTab === 'members') {
        try {
            const q = query(collection(db, `workspaces/${user.uid}/family_members`), orderBy('createdAt', 'asc'));
            const snap = await getDocs(q);
            const members = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

            if (!members.length) {
                container.innerHTML = `<p class="text-center text-slate-500 text-sm py-8">কোনো সদস্য পাওয়া যায়নি</p>`;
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
                                <input type="text" class="ed-name w-full border border-slate-300 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800"
                                    value="${nameVal.replace(/"/g, '&quot;')}" />
                            </div>
                            <div class="grid grid-cols-2 gap-2">
                                <div>
                                    <label class="block text-[11px] font-semibold text-slate-500 mb-1">সম্পর্ক</label>
                                    <select class="ed-rel w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs bg-white">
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
                                    <select class="ed-blood w-full border border-slate-300 rounded-xl px-2.5 py-2 text-xs bg-white">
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
            container.innerHTML = `<p class="text-center text-rose-500 text-xs py-6">${err.message}</p>`;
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
                await updateDoc(doc(db, `workspaces/${uid}/family_members`, btn.dataset.saveId), {
                    name: newName,
                    relation: newRel,
                    bloodGroup: newBlood,
                    updatedAt: serverTimestamp()
                });
                btn.innerText = 'সেভ হয়েছে ✓';
                setTimeout(() => location.reload(), 600);
            } catch (err) {
                alert(err.message);
                btn.disabled = false;
            }
        };
    });

    document.querySelectorAll('.del-member-btn').forEach((btn) => {
        btn.onclick = async () => {
            if (!confirm('আপনি কি নিশ্চিতভাবে এই সদস্যের প্রোফাইলটি মুছে ফেলতে চান?')) return;
            await deleteDoc(doc(db, `workspaces/${uid}/family_members`, btn.dataset.delId));
            location.reload();
        };
    });
}

function buildMedicineRowHtml(med = {}) {
    const name = (med.name || '').replace(/"/g, '&quot;');
    const dose = med.dose || med.dosage || '১+০+১ (সকাল-রাত)';
    const instruction = med.instruction || med.meal || 'খাবারের পরে';
    const duration = (med.duration || '').replace(/"/g, '&quot;');

    const doseOptions = [
        '১+০+১ (সকাল-রাত)',
        '১+১+১ (সকাল-দুপুর-রাত)',
        '১+০+০ (শুধু সকালে)',
        '০+০+১ (শুধু রাতে)',
        '০+১+০ (শুধু দুপুরে)',
        'প্রয়োজন হলে'
    ];
    const mealOptions = ['খাবারের পরে', 'খাবারের আগে', 'খালি পেটে', 'ঘুমানোর আগে'];

    return `
        <div class="med-edit-row bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2">
            <div class="flex items-center gap-2">
                <input type="text" class="med-name flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 bg-white"
                    placeholder="ওষুধের নাম (যেমন: Napa Extend)" value="${name}" />
                <button type="button" class="remove-med-row text-xs text-rose-600 bg-rose-50 px-2 py-1.5 rounded-lg font-bold">✕</button>
            </div>
            <div class="grid grid-cols-3 gap-1.5">
                <select class="med-dose border border-slate-300 rounded-lg px-1.5 py-1.5 text-[11px] bg-white">
                    ${doseOptions
                        .map((d) => `<option value="${d}" ${dose === d ? 'selected' : ''}>${d}</option>`)
                        .join('')}
                    ${!doseOptions.includes(dose) && dose ? `<option value="${dose}" selected>${dose}</option>` : ''}
                </select>
                <select class="med-meal border border-slate-300 rounded-lg px-1.5 py-1.5 text-[11px] bg-white">
                    ${mealOptions
                        .map((m) => `<option value="${m}" ${instruction === m ? 'selected' : ''}>${m}</option>`)
                        .join('')}
                    ${
                        !mealOptions.includes(instruction) && instruction
                            ? `<option value="${instruction}" selected>${instruction}</option>`
                            : ''
                    }
                </select>
                <input type="text" class="med-dur border border-slate-300 rounded-lg px-2 py-1.5 text-[11px] bg-white"
                    placeholder="কতদিন? (৭ দিন)" value="${duration}" />
            </div>
        </div>
    `;
}

async function renderMedicalRecordsEditor(container, uid) {
    try {
        const q = query(collection(db, `workspaces/${uid}/medical_records`), orderBy('createdAt', 'desc'));
        const snap = await getDocs(q);
        const records = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

        if (!records.length) {
            container.innerHTML = `<p class="text-center text-slate-500 text-sm py-8">কোনো প্রেসক্রিপশন পাওয়া যায়নি</p>`;
            return;
        }

        container.innerHTML = records
            .map((rec) => {
                const docName = rec.doctorName || rec.doctor || '';
                const chamber = rec.chamber || rec.hospital || '';
                const patient = rec.memberName || rec.patientName || 'সদস্য';
                const problem = rec.problem || rec.disease || rec.diagnosis || '';
                const advice = rec.advice || rec.notes || '';
                const nextVisit = rec.nextVisit || '';
                const meds = Array.isArray(rec.medicines) && rec.medicines.length ? rec.medicines : [{}];
                const isTarget = highlightRecordId && rec.id === highlightRecordId;

                return `
                <div class="bg-white p-4 rounded-2xl border ${
                    isTarget ? 'border-emerald-500 ring-2 ring-emerald-200' : 'border-slate-200'
                } shadow-sm space-y-3" data-rec-box="${rec.id}">
                    <div class="flex justify-between items-center border-b border-slate-100 pb-2">
                        <span class="text-xs bg-teal-100 text-teal-800 px-2.5 py-1 rounded-full font-bold">
                            👤 ${patient}
                        </span>
                        <button type="button" data-del-rec="${rec.id}"
                            class="del-rec-btn text-xs text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg font-semibold">মুছুন</button>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                            <label class="block text-[11px] font-semibold text-slate-500 mb-1">ডাক্তারের নাম</label>
                            <input type="text" class="rec-doc w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold"
                                value="${docName.replace(/"/g, '&quot;')}" />
                        </div>
                        <div>
                            <label class="block text-[11px] font-semibold text-slate-500 mb-1">চেম্বার / হাসপাতাল</label>
                            <input type="text" class="rec-chamber w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                                value="${chamber.replace(/"/g, '&quot;')}" />
                        </div>
                    </div>

                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="block text-[11px] font-semibold text-slate-500 mb-1">রোগ / সমস্যা</label>
                            <input type="text" class="rec-problem w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                                value="${problem.replace(/"/g, '&quot;')}" />
                        </div>
                        <div>
                            <label class="block text-[11px] font-semibold text-slate-500 mb-1">পরবর্তী ভিজিট</label>
                            <input type="date" class="rec-next w-full border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs"
                                value="${nextVisit}" />
                        </div>
                    </div>

                    <div>
                        <label class="block text-[11px] font-semibold text-slate-500 mb-1">ডাক্তারের পরামর্শ</label>
                        <textarea rows="2" class="rec-advice w-full border border-slate-300 rounded-xl px-3 py-1.5 text-xs">${advice}</textarea>
                    </div>

                    <div class="space-y-2 pt-1">
                        <div class="flex items-center justify-between">
                            <label class="text-xs font-bold text-slate-700">💊 ওষুধের তালিকা (সবগুলো ওষুধ লিখুন)</label>
                        </div>
                        <div class="med-rows-container space-y-2">
                            ${meds.map((m) => buildMedicineRowHtml(m)).join('')}
                        </div>
                        <button type="button" class="add-more-med-btn w-full border-2 border-dashed border-indigo-300 bg-indigo-50/60 hover:bg-indigo-100 text-indigo-700 text-xs font-bold py-2 rounded-xl">
                            + আরও ওষুধ যোগ করুন
                        </button>
                    </div>

                    <button type="button" data-save-rec="${rec.id}"
                        class="save-rec-btn w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2.5 rounded-xl shadow">
                        সব ওষুধ ও তথ্য সেভ করুন
                    </button>
                </div>`;
            })
            .join('');

        container.querySelectorAll('.add-more-med-btn').forEach((btn) => {
            btn.onclick = () => {
                const box = btn.closest('[data-rec-box]');
                const list = box.querySelector('.med-rows-container');
                list.insertAdjacentHTML('beforeend', buildMedicineRowHtml({}));
                bindRemoveRowEvents(box);
            };
        });

        container.querySelectorAll('[data-rec-box]').forEach((box) => bindRemoveRowEvents(box));

        container.querySelectorAll('.save-rec-btn').forEach((btn) => {
            btn.onclick = async () => {
                const box = btn.closest('[data-rec-box]');
                const doctorName = box.querySelector('.rec-doc').value.trim();
                const chamber = box.querySelector('.rec-chamber').value.trim();
                const problem = box.querySelector('.rec-problem').value.trim();
                const nextVisit = box.querySelector('.rec-next').value;
                const advice = box.querySelector('.rec-advice').value.trim();

                const medicines = [];
                box.querySelectorAll('.med-edit-row').forEach((row) => {
                    const name = row.querySelector('.med-name').value.trim();
                    if (name) {
                        medicines.push({
                            name,
                            dose: row.querySelector('.med-dose').value,
                            instruction: row.querySelector('.med-meal').value,
                            duration: row.querySelector('.med-dur').value.trim()
                        });
                    }
                });

                btn.innerText = 'সেভ হচ্ছে...';
                btn.disabled = true;

                try {
                    await updateDoc(doc(db, `workspaces/${uid}/medical_records`, btn.dataset.saveRec), {
                        doctorName,
                        chamber,
                        problem,
                        nextVisit,
                        advice,
                        medicines,
                        updatedAt: serverTimestamp()
                    });
                    btn.innerText = 'সেভ হয়েছে ✓';
                    setTimeout(() => location.reload(), 600);
                } catch (err) {
                    alert('সেভ করতে সমস্যা হয়েছে: ' + err.message);
                    btn.innerText = 'সব ওষুধ ও তথ্য সেভ করুন';
                    btn.disabled = false;
                }
            };
        });

        container.querySelectorAll('.del-rec-btn').forEach((btn) => {
            btn.onclick = async () => {
                if (!confirm('এই প্রেসক্রিপশনটি মুছে ফেলতে চান?')) return;
                await deleteDoc(doc(db, `workspaces/${uid}/medical_records`, btn.dataset.delRec));
                renderMedicalRecordsEditor(container, uid);
            };
        });
    } catch (err) {
        container.innerHTML = `<p class="text-center text-rose-500 text-xs py-6">${err.message}</p>`;
    }
}

function bindRemoveRowEvents(box) {
    box.querySelectorAll('.remove-med-row').forEach((rm) => {
        rm.onclick = () => {
            const rows = box.querySelectorAll('.med-edit-row');
            if (rows.length > 1) {
                rm.closest('.med-edit-row').remove();
            } else {
                rm.closest('.med-edit-row').querySelector('.med-name').value = '';
            }
        };
    });
}

setInterval(injectEditControls, 1200);

// লগইন পেজে "পাসওয়ার্ড ভুলে গেছেন?" (Forgot Password) বাটন যুক্ত করা
import('https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js').then(({ sendPasswordResetEmail }) => {
    setInterval(() => {
        const loginSubmitBtn = Array.from(document.querySelectorAll('button')).find(
            (b) => b.innerText && b.innerText.trim() === 'লগইন করুন'
        );
        if (loginSubmitBtn && !document.getElementById('jibonix-forgot-pw-btn')) {
            const forgotBtn = document.createElement('button');
            forgotBtn.id = 'jibonix-forgot-pw-btn';
            forgotBtn.type = 'button';
            forgotBtn.className =
                'w-full mt-3 text-center text-xs font-semibold text-indigo-700 hover:underline';
            forgotBtn.innerText = 'পাসওয়ার্ড ভুলে গেছেন? রিসেট লিংক পাঠান';
            forgotBtn.onclick = async () => {
                const emailInput = document.querySelector('input[type="email"], input[placeholder*="gmail"], input');
                const email = emailInput ? emailInput.value.trim() : '';
                if (!email) {
                    alert('অনুগ্রহ করে উপরের ঘরে আপনার ইমেইল অ্যাড্রেসটি লিখুন।');
                    return;
                }
                try {
                    await sendPasswordResetEmail(auth, email);
                    alert('আপনার ইমেইলে (' + email + ') পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে! ইনবক্স বা Spam ফোল্ডার চেক করুন।');
                } catch (err) {
                    alert('সমস্যা হয়েছে: ' + err.message);
                }
            };
            loginSubmitBtn.parentElement.appendChild(forgotBtn);
        }
    }, 1000);
});
