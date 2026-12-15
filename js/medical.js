import { db } from './firebase-config.js';
import { 
    collection, addDoc, onSnapshot, query, orderBy, deleteDoc, updateDoc, doc, serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

let activeWorkspaceId = null;
let familyMembersCache = [];
let medicalRecordsCache = [];
let selectedMemberFilter = "ALL";
let compressedImageBase64 = "";

// Initialize Medical Module
export function initMedicalModule(workspaceId) {
    activeWorkspaceId = workspaceId;

    // Navigation Events
    document.getElementById('open-medical-module').addEventListener('click', () => {
        document.getElementById('dashboard-view').classList.add('hidden');
        document.getElementById('medical-view').classList.remove('hidden');
    });

    document.getElementById('back-to-dashboard').addEventListener('click', () => {
        document.getElementById('medical-view').classList.add('hidden');
        document.getElementById('dashboard-view').classList.remove('hidden');
    });

    // Modal Open/Close
    const medModal = document.getElementById('medical-modal');
    document.getElementById('open-add-medical-btn').addEventListener('click', () => {
        populateMemberDropdown();
        document.getElementById('medicine-inputs-list').innerHTML = '';
        addMedicineRow(); // Add one default medicine input row
        compressedImageBase64 = "";
        document.getElementById('rx-preview-box').classList.add('hidden');
        medModal.classList.remove('hidden');
    });

    document.getElementById('close-medical-modal').addEventListener('click', () => {
        medModal.classList.add('hidden');
    });

    // Add More Medicine Row Button
    document.getElementById('add-med-row-btn').addEventListener('click', addMedicineRow);

    // Handle Prescription Image Upload & Auto-Compression (Mobile Camera/Gallery)
    document.getElementById('rx-image-input').addEventListener('change', handleImageCompression);

    // Save Medical Record Form
    document.getElementById('medical-form').addEventListener('submit', saveMedicalRecord);

    // Image Lightbox Close
    document.getElementById('close-lightbox').addEventListener('click', () => {
        document.getElementById('image-lightbox').classList.add('hidden');
    });

    listenFamilyMembers();
    listenMedicalRecords();
}

// Listen to Family Members for Tabs & Dropdown
function listenFamilyMembers() {
    const q = query(collection(db, `workspaces/${activeWorkspaceId}/family_members`), orderBy("createdAt", "asc"));
    onSnapshot(q, (snapshot) => {
        familyMembersCache = [];
        snapshot.forEach(d => familyMembersCache.push({ id: d.id, ...d.data() }));
        renderMemberFilterTabs();
    });
}

function renderMemberFilterTabs() {
    const container = document.getElementById('med-member-tabs');
    container.innerHTML = `<button class="med-tab ${selectedMemberFilter === 'ALL' ? 'active-tab' : ''}" data-id="ALL">সকলের রেকর্ড</button>`;
    
    familyMembersCache.forEach(m => {
        const isActive = selectedMemberFilter === m.id ? 'active-tab' : '';
        container.innerHTML += `<button class="med-tab ${isActive}" data-id="${m.id}">${m.name}</button>`;
    });

    container.querySelectorAll('.med-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            selectedMemberFilter = btn.getAttribute('data-id');
            renderMemberFilterTabs();
            renderMedicalRecords();
        });
    });
}

function populateMemberDropdown() {
    const select = document.getElementById('med-patient-select');
    select.innerHTML = '';
    familyMembersCache.forEach(m => {
        select.innerHTML += `<option value="${m.id}" data-name="${m.name}">${m.name} (${m.relation})</option>`;
    });
}

// Dynamic Medicine Row Builder
function addMedicineRow() {
    const list = document.getElementById('medicine-inputs-list');
    const row = document.createElement('div');
    row.className = "med-row-box";
    row.innerHTML = `
        <input type="text" class="med-name" placeholder="ওষুধের নাম (যেমন: Napa Extend)" required>
        <div class="med-row-grid">
            <select class="med-dose">
                <option value="১+০+১ (সকাল-রাত)">১+০+১ (সকাল-রাত)</option>
                <option value="১+১+১ (সকাল-দুপুর-রাত)">১+১+১ (সকাল-দুপুর-রাত)</option>
                <option value="১+০+০ (শুধু সকালে)">১+০+০ (শুধু সকালে)</option>
                <option value="০+০+১ (শুধু রাতে)">০+০+১ (শুধু রাতে)</option>
                <option value="প্রয়োজন হলে (SOS)">প্রয়োজন হলে (SOS)</option>
            </select>
            <select class="med-meal">
                <option value="খাবারের পরে">খাবারের পরে</option>
                <option value="খাবারের আগে">খাবারের আগে</option>
                <option value="যেকোনো সময়">যেকোনো সময়</option>
            </select>
        </div>
        <div class="med-row-bottom">
            <input type="text" class="med-duration" placeholder="কতদিন? (যেমন: ৭ দিন / চলবে)">
            <button type="button" class="remove-med-btn" onclick="this.parentElement.parentElement.remove()">মুছুন</button>
        </div>
    `;
    list.appendChild(row);
}

// Compress Camera/Gallery Photo so it saves fast & works offline in Firestore
function handleImageCompression(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(event) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 900;
            const scale = MAX_WIDTH / img.width;
            canvas.width = img.width > MAX_WIDTH ? MAX_WIDTH : img.width;
            canvas.height = img.width > MAX_WIDTH ? img.height * scale : img.height;

            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            
            compressedImageBase64 = canvas.toDataURL('image/jpeg', 0.65);
            const previewImg = document.getElementById('rx-preview-img');
            previewImg.src = compressedImageBase64;
            document.getElementById('rx-preview-box').classList.remove('hidden');
        };
        img.src = event.target.result;
    };
    reader.readAsDataURL(file);
}

// Save Record to Firestore
async function saveMedicalRecord(e) {
    e.preventDefault();
    const saveBtn = document.getElementById('save-medical-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = "সেভ হচ্ছে...";

    try {
        const patientSelect = document.getElementById('med-patient-select');
        const memberId = patientSelect.value;
        const memberName = patientSelect.options[patientSelect.selectedIndex]?.getAttribute('data-name') || "সদস্য";

        // Collect all medicines
        const medicines = [];
        document.querySelectorAll('.med-row-box').forEach(row => {
            const name = row.querySelector('.med-name').value.trim();
            if (name) {
                medicines.push({
                    name,
                    dose: row.querySelector('.med-dose').value,
                    meal: row.querySelector('.med-meal').value,
                    duration: row.querySelector('.med-duration').value.trim()
                });
            }
        });

        await addDoc(collection(db, `workspaces/${activeWorkspaceId}/medical_records`), {
            memberId,
            memberName,
            doctorName: document.getElementById('med-doctor-name').value.trim(),
            specialty: document.getElementById('med-specialty').value.trim(),
            hospital: document.getElementById('med-hospital').value.trim(),
            visitDate: document.getElementById('med-visit-date').value,
            nextVisitDate: document.getElementById('med-next-date').value,
            disease: document.getElementById('med-disease').value.trim(),
            advice: document.getElementById('med-advice').value.trim(),
            medicines,
            prescriptionImage: compressedImageBase64,
            createdAt: serverTimestamp()
        });

        e.target.reset();
        document.getElementById('medical-modal').classList.add('hidden');
    } catch (err) {
        alert("সেভ করতে সমস্যা হয়েছে: " + err.message);
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "প্রেসক্রিপশন সেভ করুন";
    }
}

// Listen & Render Medical Records
function listenMedicalRecords() {
    const q = query(collection(db, `workspaces/${activeWorkspaceId}/medical_records`), orderBy("createdAt", "desc"));
    onSnapshot(q, (snapshot) => {
        medicalRecordsCache = [];
        snapshot.forEach(d => medicalRecordsCache.push({ id: d.id, ...d.data() }));
        renderMedicalRecords();
    });
}

function renderMedicalRecords() {
    const listContainer = document.getElementById('medical-records-list');
    const filtered = selectedMemberFilter === "ALL" 
        ? medicalRecordsCache 
        : medicalRecordsCache.filter(r => r.memberId === selectedMemberFilter);

    if (filtered.length === 0) {
        listContainer.innerHTML = `<div class="empty-box">কোনো ডাক্তারের পরামর্শ বা প্রেসক্রিপশন পাওয়া যায়নি। উপরে "+ নতুন প্রেসক্রিপশন" বাটনে চাপ দিয়ে যোগ করুন।</div>`;
        return;
    }

    listContainer.innerHTML = "";
    filtered.forEach(rec => {
        let medHtml = `<div class="rx-med-list"><strong>💊 ওষুধের তালিকা:</strong><ul>` + 
            (rec.medicines && rec.medicines.length > 0
                ? rec.medicines.map(m => `<li><b>${m.name}</b> — ${m.dose || ''} (${m.meal || ''}) ${m.duration ? `[${m.duration}]` : ''}</li>`).join('')
                : `<li style="color:#64748b;">কোনো ওষুধ যুক্ত করা হয়নি</li>`) +
            `</ul>
            <button type="button" class="edit-rx-btn" data-id="${rec.id}" style="margin-top:10px;width:100%;background:#059669;color:#fff;border:none;padding:9px 12px;border-radius:8px;font-weight:700;font-size:13px;cursor:pointer;">
                + আরও ওষুধ যোগ করুন / প্রেসক্রিপশন এডিট
            </button>
        </div>`;

        const imgBtnHtml = rec.prescriptionImage 
            ? `<button class="view-rx-btn" data-img="${rec.prescriptionImage}">📄 প্রেসক্রিপশনের ছবি দেখুন</button>` 
            : '';

        const nextDateBadge = rec.nextVisitDate 
            ? `<span class="next-visit-badge">🗓️ পরবর্তী ভিজিট: ${rec.nextVisitDate}</span>` 
            : '';

        const card = document.createElement('div');
        card.className = "rx-card";
        card.innerHTML = `
            <div class="rx-card-header">
                <div>
                    <span class="patient-tag">👤 ${rec.memberName}</span>
                    <h4>👨‍⚕️ ${rec.doctorName} ${rec.specialty ? `<small>(${rec.specialty})</small>` : ''}</h4>
                    ${rec.hospital ? `<p class="rx-sub">🏥 ${rec.hospital}</p>` : ''}
                </div>
                <div style="display:flex;align-items:center;gap:8px;">
                    <button type="button" class="edit-rx-btn" data-id="${rec.id}" title="এডিট করুন" style="background:#eef2ff;color:#3730a3;border:1px solid #c7d2fe;padding:5px 9px;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;">✏️ এডিট</button>
                    <button class="del-rx-btn" data-id="${rec.id}" title="মুছে ফেলুন">🗑️</button>
                </div>
            </div>
            <div class="rx-meta">
                ${rec.visitDate ? `<span>📅 দেখানোর তারিখ: ${rec.visitDate}</span>` : ''}
                ${nextDateBadge}
            </div>
            ${rec.disease ? `<div class="rx-disease">🩺 <b>রোগ/সমস্যা:</b> ${rec.disease}</div>` : ''}
            ${rec.advice ? `<div class="rx-advice">📝 <b>ডাক্তারের পরামর্শ:</b> ${rec.advice}</div>` : ''}
            ${medHtml}
            <div class="rx-actions">${imgBtnHtml}</div>
        `;
        listContainer.appendChild(card);
    });

    listContainer.querySelectorAll('.edit-rx-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const rec = medicalRecordsCache.find(r => r.id === btn.getAttribute('data-id'));
            if (rec) openRxEditModal(rec);
        });
    });

    listContainer.querySelectorAll('.view-rx-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('lightbox-img').src = btn.getAttribute('data-img');
            document.getElementById('image-lightbox').classList.remove('hidden');
        });
    });

    listContainer.querySelectorAll('.del-rx-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (confirm("আপনি কি নিশ্চিতভাবে এই প্রেসক্রিপশন রেকর্ডটি মুছে ফেলতে চান?")) {
                await deleteDoc(doc(db, `workspaces/${activeWorkspaceId}/medical_records`, btn.getAttribute('data-id')));
            }
        });
    });
}

function createMedRowElement(m = {}) {
    const row = document.createElement('div');
    row.className = 'rx-edit-med-row';
    row.style.cssText = 'background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:10px;margin-bottom:8px;';
    const doses = ['১+০+১ (সকাল-রাত)', '১+১+১ (সকাল-দুপুর-রাত)', '১+০+০ (শুধু সকালে)', '০+০+১ (শুধু রাতে)', '০+১+০ (শুধু দুপুরে)', 'প্রয়োজন হলে'];
    const meals = ['খাবারের পরে', 'খাবারের আগে', 'খালি পেটে', 'ঘুমানোর আগে'];
    const curDose = m.dose || '১+০+১ (সকাল-রাত)';
    const curMeal = m.meal || 'খাবারের পরে';

    row.innerHTML = `
        <div style="display:flex;gap:6px;margin-bottom:6px;">
            <input type="text" class="ed-m-name" placeholder="ওষুধের নাম (যেমন: Napa Extend)" value="${(m.name || '').replace(/"/g, '&quot;')}" style="flex:1;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-weight:700;font-size:13px;" />
            <button type="button" class="ed-m-del" style="background:#fee2e2;color:#b91c1c;border:none;padding:0 10px;border-radius:8px;font-weight:700;cursor:pointer;">✕</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
            <select class="ed-m-dose" style="padding:7px 4px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;background:#fff;">
                ${doses.map(d => `<option value="${d}" ${curDose === d ? 'selected' : ''}>${d}</option>`).join('')}
                ${!doses.includes(curDose) && curDose ? `<option value="${curDose}" selected>${curDose}</option>` : ''}
            </select>
            <select class="ed-m-meal" style="padding:7px 4px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;background:#fff;">
                ${meals.map(ml => `<option value="${ml}" ${curMeal === ml ? 'selected' : ''}>${ml}</option>`).join('')}
                ${!meals.includes(curMeal) && curMeal ? `<option value="${curMeal}" selected>${curMeal}</option>` : ''}
            </select>
            <input type="text" class="ed-m-dur" placeholder="কতদিন? (৭ দিন)" value="${(m.duration || '').replace(/"/g, '&quot;')}" style="padding:7px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;" />
        </div>
    `;
    row.querySelector('.ed-m-del').onclick = () => row.remove();
    return row;
}

function openRxEditModal(rec) {
    let modal = document.getElementById('rx-inline-edit-modal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'rx-inline-edit-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.65);display:flex;align-items:flex-end;justify-content:center;';
    modal.innerHTML = `
        <div style="background:#fff;width:100%;max-width:540px;max-height:92vh;border-radius:20px 20px 0 0;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 -10px 25px rgba(0,0,0,0.2);">
            <div style="background:#1e293b;color:#fff;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;">
                <div>
                    <div style="font-weight:700;font-size:15px;">প্রেসক্রিপশন ও ওষুধ এডিট (${rec.memberName})</div>
                    <div style="font-size:11px;color:#cbd5e1;">ডাক্তারের দেওয়া সবগুলো ওষুধ এখানে যোগ করুন</div>
                </div>
                <button type="button" id="close-rx-edit-modal" style="background:#334155;color:#fff;border:none;padding:6px 12px;border-radius:8px;font-weight:700;cursor:pointer;">✕ বন্ধ</button>
            </div>
            <div style="padding:16px;overflow-y:auto;flex:1;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
                    <div>
                        <label style="display:block;font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">ডাক্তারের নাম</label>
                        <input type="text" id="ed-rx-doc" value="${(rec.doctorName || '').replace(/"/g, '&quot;')}" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;font-weight:700;" />
                    </div>
                    <div>
                        <label style="display:block;font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">হাসপাতাল / চেম্বার</label>
                        <input type="text" id="ed-rx-hosp" value="${(rec.hospital || '').replace(/"/g, '&quot;')}" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;" />
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
                    <div>
                        <label style="display:block;font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">রোগ / সমস্যা</label>
                        <input type="text" id="ed-rx-dis" value="${(rec.disease || '').replace(/"/g, '&quot;')}" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;" />
                    </div>
                    <div>
                        <label style="display:block;font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">পরবর্তী ভিজিট</label>
                        <input type="date" id="ed-rx-next" value="${rec.nextVisitDate || ''}" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;" />
                    </div>
                </div>
                <div style="margin-bottom:12px;">
                    <label style="display:block;font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">ডাক্তারের পরামর্শ</label>
                    <textarea id="ed-rx-adv" rows="2" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;">${rec.advice || ''}</textarea>
                </div>
                <div style="margin-bottom:8px;font-weight:700;font-size:13px;color:#0f172a;">💊 ওষুধের তালিকা (সবগুলো ওষুধ লিখুন):</div>
                <div id="ed-rx-meds-box"></div>
                <button type="button" id="ed-rx-add-med" style="width:100%;padding:10px;border:2px dashed #6366f1;background:#eef2ff;color:#4338ca;border-radius:10px;font-weight:700;font-size:13px;cursor:pointer;margin-top:4px;">
                    + আরও ওষুধ যোগ করুন
                </button>
            </div>
            <div style="padding:12px 16px;border-top:1px solid #e2e8f0;background:#f8fafc;">
                <button type="button" id="ed-rx-save-btn" style="width:100%;padding:12px;background:#059669;color:#fff;border:none;border-radius:10px;font-weight:700;font-size:14px;cursor:pointer;">
                    সব ওষুধ ও তথ্য সেভ করুন
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const medsBox = modal.querySelector('#ed-rx-meds-box');
    const existingMeds = (rec.medicines && rec.medicines.length > 0) ? rec.medicines : [{}];
    existingMeds.forEach(m => medsBox.appendChild(createMedRowElement(m)));

    modal.querySelector('#ed-rx-add-med').onclick = () => {
        medsBox.appendChild(createMedRowElement({}));
    };

    modal.querySelector('#close-rx-edit-modal').onclick = () => modal.remove();

    modal.querySelector('#ed-rx-save-btn').onclick = async (e) => {
        const btn = e.target;
        const medicines = [];
        medsBox.querySelectorAll('.rx-edit-med-row').forEach(r => {
            const name = r.querySelector('.ed-m-name').value.trim();
            if (name) {
                medicines.push({
                    name,
                    dose: r.querySelector('.ed-m-dose').value,
                    meal: r.querySelector('.ed-m-meal').value,
                    duration: r.querySelector('.ed-m-dur').value.trim()
                });
            }
        });

        btn.innerText = 'সেভ হচ্ছে...';
        btn.disabled = true;
        try {
            await updateDoc(doc(db, `workspaces/${activeWorkspaceId}/medical_records`, rec.id), {
                doctorName: modal.querySelector('#ed-rx-doc').value.trim(),
                hospital: modal.querySelector('#ed-rx-hosp').value.trim(),
                disease: modal.querySelector('#ed-rx-dis').value.trim(),
                nextVisitDate: modal.querySelector('#ed-rx-next').value,
                advice: modal.querySelector('#ed-rx-adv').value.trim(),
                medicines,
                updatedAt: serverTimestamp()
            });
            modal.remove();
        } catch (err) {
            alert('সেভ করতে সমস্যা হয়েছে: ' + err.message);
            btn.innerText = 'সব ওষুধ ও তথ্য সেভ করুন';
            btn.disabled = false;
        }
    };
}
