/* ============================================================
   نظام إدارة الإجازات - شئون العاملين - جامعة الإسكندرية
   الإصدار الكامل v5
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {

    // ====================== الإعدادات الثابتة ======================
    const CASUAL_DAYS = 7;
    const SICK_DAYS = 30;
    const ADMIN_USERNAME = 'admin';
    const ADMIN_PASSWORD = 'admin123';
    const VACATION_PAGE_SIZE = 50;
    const MAX_AUTO_BACKUPS = 10;

    const DEFAULT_HOLIDAYS = [
        { date: '2026-01-01', name: 'رأس السنة' },
        { date: '2026-05-01', name: 'عيد العمال' },
        { date: '2026-10-06', name: 'عيد القوات المسلحة' },
        { date: '2026-12-25', name: 'عيد الميلاد' }
    ];

    const DEFAULT_SHORTCUTS = {
        help:        { keys: ['Ctrl', '/'],          label_ar: 'عرض قائمة الاختصارات',       label_en: 'Show shortcuts help',       icon: '❓' },
        sidebar:     { keys: ['Alt', 'S'],           label_ar: 'فتح/إغلاق القائمة الجانبية', label_en: 'Toggle sidebar',            icon: '☰' },
        save:        { keys: ['Ctrl', 'S'],          label_ar: 'حفظ البيانات',                label_en: 'Save data',                 icon: '💾' },
        logout:      { keys: ['Ctrl', 'Q'],          label_ar: 'تسجيل الخروج',                label_en: 'Logout',                    icon: '🚪' },
        prevSection: { keys: ['Alt', 'ArrowUp'],     label_ar: 'القسم السابق',                label_en: 'Previous section',          icon: '⬆️' },
        nextSection: { keys: ['Alt', 'ArrowDown'],   label_ar: 'القسم التالي',                label_en: 'Next section',              icon: '⬇️' },
        prevTab:     { keys: ['Alt', 'ArrowLeft'],   label_ar: 'التبويب السابق',              label_en: 'Previous tab',              icon: '⬅️' },
        nextTab:     { keys: ['Alt', 'ArrowRight'],  label_ar: 'التبويب التالي',              label_en: 'Next tab',                  icon: '➡️' }
    };

    const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll', 'click', 'input'];

    // ====================== طبقة التخزين ======================
    const storage = {
        db: null,
        async init() {
            return new Promise((resolve) => {
                try {
                    const request = indexedDB.open('VacationDB', 3);
                    request.onupgradeneeded = (e) => {
                        const db = e.target.result;
                        if (!db.objectStoreNames.contains('appData')) {
                            db.createObjectStore('appData', { keyPath: 'key' });
                        }
                    };
                    request.onsuccess = (e) => { this.db = e.target.result; resolve(); };
                    request.onerror = () => { this.db = null; resolve(); };
                } catch { this.db = null; resolve(); }
            });
        },
        async getItem(key) {
            if (!this.db) {
                try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
            }
            return new Promise((resolve) => {
                try {
                    const tx = this.db.transaction('appData', 'readonly');
                    const store = tx.objectStore('appData');
                    const req = store.get(key);
                    req.onsuccess = () => resolve(req.result ? req.result.value : null);
                    req.onerror = () => resolve(null);
                } catch { resolve(null); }
            });
        },
        async setItem(key, value) {
            if (!this.db) { localStorage.setItem(key, JSON.stringify(value)); return; }
            return new Promise((resolve) => {
                try {
                    const tx = this.db.transaction('appData', 'readwrite');
                    const store = tx.objectStore('appData');
                    store.put({ key, value });
                    tx.oncomplete = resolve;
                } catch { resolve(); }
            });
        }
    };

    // ====================== المتغيرات العامة ======================
    let users = {};
    let vacations = [];
    let requests = [];
    let notifications = [];
    let permissions = [];
    let holidays = [];
    let editingHolidayDate = null;
    let auditLog = [];

    function isPermissionApproved(permission) {
        return !permission.status || permission.status === 'approved';
    }

    let currentUser = null;
    let isAdmin = false;
    let undoStack = [];
    let redoStack = [];

    let selectedFiscalYear = 'all';
    let reportFiscalYear = 'all';
    let reportEmployeeFilter = 'all';
    let reportEmployeeSearch = '';
    let reportTypeFilter = 'all';
    let vacationEmployeeFilter = 'all';
    let vacationSearchFilter = '';
    let vacationTypeFilter = 'all';
    let searchFiscalYear = 'all';
    let summaryFiscalYear = 'all';
    let summaryEmployeeFilter = 'all';
    let summaryFilter = '';
    let adminMonthlyYear = 'all';
    let adminMonthlyMonth = 'all';
    let auditFilter = '';

    let saturdayOff = true;
    let darkMode = false;
    let hijriEnabled = false;
    let notificationSoundEnabled = true;
    let whatsappNumber = '';
    let notificationAudioCtx = null;
    let knownUnreadNotificationIds = new Set();
    const TAB_SYNC_ID = Math.random().toString(36).slice(2);
    const syncChannel = typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('vacation_app_sync')
        : null;

    let vacationDisplayLimit = VACATION_PAGE_SIZE;
    let currentLang = localStorage.getItem('lang') || 'ar';
    let currentSection = 'user-panel';

    let typeChartInstance, monthlyChartInstance, yearlyChartInstance;
    let customShortcuts = {};
    let navHudTimer = null;

    // الجلسة
    let sessionTimeoutEnabled = false;
    let sessionDurationMinutes = 30;
    let sessionWarningMinutes = 2;
    let sessionTimer = null;
    let sessionWarningTimer = null;
    let sessionCountdownInterval = null;
    let lastActivityTime = Date.now();
    let sessionWarningShown = false;
    let lastActivityThrottle = 0;

    // النسخ التلقائي
    let autoBackupEnabled = false;
    let backupFrequency = 'daily';
    let autoBackupTimer = null;

    // ====================== الترجمة (i18n) ======================
    const TRANSLATIONS = {
        ar: {
            translation: {
                app_name: "شئون العاملين", app_university: "جامعة الإسكندرية",
                main_menu: "القائمة الرئيسية",
                group_user: "👤 المستخدم", group_admin: "🛡️ المشرف", group_general: "⚙️ عام",
                settings_label: "الإعدادات", backup_label: "النسخ الاحتياطي",
                login: "تسجيل الدخول", username: "اسم المستخدم", password: "كلمة المرور",
                enter: "دخول", create_account: "إنشاء حساب جديد", new_user: "مستخدم جديد",
                name: "الاسم", birthdate: "تاريخ الميلاد", register: "تسجيل",
                saturday_off: "السبت عطلة",
                user_panel: "لوحة المستخدم", age: "العمر", years: "سنة",
                allocated_regular: "اعتيادية مخصصة", remaining_regular: "متبقي اعتيادية",
                remaining_casual: "متبقي عارضة", remaining_sick: "متبقي مرضية",
                unlimited_types: "أنواع غير محدودة: وضع، رعاية طفل، غير مدفوعة",
                edit_my_data: "تعديل بياناتي", delete_my_account: "حذف حسابي",
                manage_users: "إدارة المستخدمين", add: "إضافة", update: "تحديث",
                cancel: "إلغاء", all_users: "جميع المستخدمين", toggle_list: "إظهار/إخفاء القائمة",
                new_vacation: "تسجيل إجازة جديدة", vacation_type: "نوع الإجازة",
                regular: "اعتيادية", casual: "عارضة", sick: "مرضية",
                maternity: "وضع", childcare: "رعاية طفل", unpaid: "غير مدفوعة",
                add_range: "إضافة نطاق (من - إلى)", add_range_btn: "إضافة النطاق",
                add_single_dates: "أو إضافة تواريخ فردية", add_another_date: "+ تاريخ آخر",
                submit_vacation: "📨 تقديم طلب الإجازة",
                notifications: "🔔 الإشعارات", nav_notifications: "الإشعارات",
                notifications_title: "الإشعارات", mark_all_read: "تحديد الكل كمقروء",
                clear_read_notifications: "حذف الإشعارات المقروءة", no_notifications: "لا توجد إشعارات.",
                notification_new_request_title: "طلب إجازة جديد",
                notification_new_request: "قدّم {username} طلب إجازة ({leaveType}).",
                notification_request_approved_title: "تم اعتماد طلب الإجازة",
                notification_request_approved: "تم اعتماد طلب الإجازة ({leaveType}).",
                notification_request_rejected_title: "تم رفض طلب الإجازة",
                notification_request_rejected: "تم رفض طلب الإجازة ({leaveType}).",
                notification_request_cancelled_title: "إلغاء طلب إجازة",
                notification_request_cancelled: "ألغى {username} طلب الإجازة ({leaveType}).",
                notification_user_registered_title: "تسجيل موظف جديد",
                notification_user_registered: "أنشأ {username} حساباً جديداً.",
                notification_new_permission_title: "إذن جديد",
                notification_new_permission: "قدّم {username} طلب {permissionLabel} بتاريخ {date}.",
                notification_new_mission_title: "مأمورية جديدة",
                notification_new_mission: "قدّم {username} طلب مأمورية بتاريخ {date}.",
                notification_permission_approved_title: "تم قبول طلب الإذن أو المأمورية",
                notification_permission_approved: "تم قبول طلب {permissionLabel} بتاريخ {date}.",
                notification_permission_rejected_title: "تم رفض طلب الإذن أو المأمورية",
                notification_permission_rejected: "تم رفض طلب {permissionLabel} بتاريخ {date}.",
                notification_permission_cancelled_title: "إلغاء طلب إذن أو مأمورية",
                notification_permission_cancelled: "ألغى {username} طلب {permissionLabel} بتاريخ {date}.",
                notification_holiday_added_title: "إضافة عطلة",
                notification_holiday_added: "تمت إضافة {holidayType} «{holidayName}» بتاريخ {date}.",
                notification_holiday_updated_title: "تعديل عطلة",
                notification_holiday_updated: "تم تعديل {holidayType} «{holidayName}» لتكون بتاريخ {date}.",
                notification_holiday_deleted_title: "حذف عطلة",
                notification_holiday_deleted: "تم حذف {holidayType} «{holidayName}» بتاريخ {date}.",
                notification_unknown_title: "إشعار",
                notification_unknown_message: "لديك إشعار جديد.",
                notification_review_note: "ملاحظة المشرف: {note}",
                notification_open: "عرض", notification_mark_read: "تحديد كمقروء",
                notification_delete: "حذف", notification_unread_count: "{count} غير مقروء",
                notification_sound: "🔔 صوت الإشعارات",
                notification_sound_on_btn: "🔔 صوت التنبيه: مفعّل",
                notification_sound_off_btn: "🔇 صوت التنبيه: مكتوم",
                test_notification_sound: "🔊 اختبار الصوت",
                notification_sound_enabled: "تم تفعيل التنبيه الصوتي للإشعارات",
                notification_sound_disabled: "تم كتم التنبيه الصوتي للإشعارات",
                notification_sound_tested: "تم تشغيل نغمة التنبيه",
                permission_request_submitted: "تم إرسال طلب الإذن للموافقة",
                mission_request_submitted: "تم إرسال طلب المأمورية للموافقة",
                pending_permissions_title: "طلبات الأذونات والمأموريات بانتظار الموافقة",
                no_pending_permissions: "لا توجد طلبات أذونات أو مأموريات بانتظار الموافقة.",
                permission_status: "الحالة",
                my_requests: "📋 طلباتي", all_requests: "جميع طلبات الإجازات", nav_my_requests: "طلباتي", pending_requests: "⏳ طلبات بانتظار الموافقة",
                permissions: "⏰ الأذونات (ساعتان - مرة واحدة أسبوعياً)", nav_permissions: "الأذونات (ساعتان - مرة واحدة أسبوعياً)",
                permission_type: "نوع الأذن", permission_two_hours: "إذن (ساعتان)",
                permission_session: "موعد الإذن", mission: "المأموريات",
                mission_date_range: "نطاق المأمورية (من - إلى)", from_date: "من تاريخ", to_date: "إلى تاريخ",
                add_mission_range: "إضافة نطاق المأمورية", mission_added: "تم تسجيل المأمورية",
                full_day: "يوم كامل", no_working_dates: "لا توجد أيام عمل ضمن هذا النطاق",
                morning: "صباحي", evening: "مسائي",
                permission_date: "تاريخ الأذن", submit_permission: "إرسال الطلب",
                my_permissions: "أذوناتي", date: "التاريخ", type: "النوع",
                all_types: "كل الأنواع",
                duration: "المدة", delete: "حذف", two_hours: "ساعتان",
                holidays: "🎉 إدارة العطلات الرسمية", holiday_name: "اسم العطلة",
                nav_holidays: "العطلات الرسمية والطارئة",
                employee_holidays_title: "🎉 العطلات الرسمية والطارئة",
                holidays_total_count: "إجمالي العطلات",
                holidays_official_count: "العطلات الرسمية",
                holidays_emergency_count: "العطلات الطارئة",
                holiday_date: "التاريخ", no_holidays: "لا توجد عطلات",
                holiday_kind: "نوع العطلة", official_holiday: "عطلة رسمية",
                emergency_holiday: "عطلة طارئة", holiday_reason: "سبب العطلة الطارئة",
                holiday_reason_label: "السبب: {reason}", edit_holiday: "تعديل",
                update_holiday: "حفظ التعديل", cancel_edit: "إلغاء التعديل",
                holiday_updated: "تم تعديل العطلة", holiday_not_found: "لم تعد هذه العطلة موجودة",
                audit_log: "📜 سجل التدقيق", clear_log: "مسح السجل",
                filter_audit: "تصفية (اسم المستخدم / الحدث)",
                datetime: "التاريخ والوقت", actor: "المنفّذ", event: "الحدث", details: "التفاصيل",
                vacation_log: "سجل الإجازات", fiscal_year: "السنة المالية", all_years: "الكل",
                undo: "↩ تراجع", redo: "↪ إعادة", save: "💾 حفظ",
                export_excel: "📊 Excel", export_pdf: "📄 PDF", save_as: "📁 JSON",
                import: "📂 استيراد", logout: "🚪 خروج", nav_logout: "خروج",
                search_user: "بحث عن مستخدم", search: "بحث",
                reports: "📊 التقارير والإحصائيات", nav_reports: "التقارير والإحصائيات", print_report: "🖨️ طباعة التقرير",
                type_distribution: "توزيع أنواع الإجازات", monthly_vacations: "الإجازات الشهرية",
                report_total_days: "إجمالي أيام الإجازات", report_employee_count: "عدد الموظفين", report_type_count: "أنواع الإجازات",
                no_report_data: "لا توجد إجازات تطابق المرشحات.",
                yearly_accumulation: "📈 تراكم الإجازات عبر السنوات المالية",
                admin_summary: "👥 ملخص عام للموظفين", print_summary: "🖨️ طباعة الملخص",
                total_users: "إجمالي الموظفين", total_vacations: "إجمالي الإجازات",
                pending_count: "قيد المراجعة", total_permissions: "إجمالي الأذونات",
                all_employees: "جميع الموظفين",
                calendar_year: "السنة الميلادية", month: "الشهر", all_months: "كل الشهور",
                monthly_employee_report: "الإجازات الشهرية للموظفين", other_leave_types: "أنواع أخرى",
                top_users: "🏆 أعلى الموظفين في استخدام الإجازات",
                rank: "#", employee: "الموظف", total_days: "إجمالي الأيام",
                detailed_balances: "📋 الأرصدة التفصيلية",
                search_by_name: "بحث باسم الموظف",
                th_alloc_regular: "اعتيادي (مخصص)", th_used_regular: "اعتيادي (مستخدم)", th_remain_regular: "اعتيادي (متبقي)",
                th_used_casual: "عارضة (مستخدم)", th_remain_casual: "عارضة (متبقي)",
                th_used_sick: "مرضية (مستخدم)", th_remain_sick: "مرضية (متبقي)",
                th_perms: "أذونات",
                export_settings: "⚙️ تصدير الإعدادات", import_settings: "📥 استيراد الإعدادات",
                enable_hijri: "📅 التقويم الهجري", whatsapp_notify: "📱 إشعار واتساب",
                whatsapp_number: "رقم الواتساب (اختياري)", save_number: "حفظ الرقم",
                whatsapp_hint: "عند اعتماد أو رفض طلب إجازة، سيُفتح واتساب برسالة جاهزة لإرسالها للموظف.",
                whatsapp_note: "⚠️ أدخل الرقم بالصيغة الدولية بدون + أو 00.",
                pending: "قيد المراجعة", approved: "معتمد", rejected: "مرفوض",
                request_submitted_at: "تاريخ التقديم", review_note: "📝 ملاحظة المشرف",
                cancel_request: "إلغاء الطلب", approve: "✅ اعتماد", reject: "❌ رفض",
                days_count: "يوم", no_requests: "لا توجد طلبات سابقة.",
                no_pending: "لا توجد طلبات بانتظار الموافقة.",
                saved: "تم حفظ البيانات بنجاح", imported: "تم الاستيراد بنجاح",
                invalid_file: "ملف غير صالح", enter_all_fields: "املأ جميع الحقول",
                user_exists: "اسم المستخدم موجود", user_not_found: "لم يتم العثور على المستخدم.",
                wrong_credentials: "اسم المستخدم أو كلمة المرور غير صحيحة",
                registered: "تم التسجيل بنجاح. يمكنك تسجيل الدخول الآن.",
                birthdate_future: "تاريخ الميلاد لا يمكن أن يكون في المستقبل",
                select_dates: "اختر تاريخ البداية والنهاية",
                end_before_start: "تاريخ النهاية قبل البداية",
                add_at_least_one: "أضف تاريخاً واحداً على الأقل",
                date_conflict: "التاريخ {date} مسجل مسبقاً.",
                balance_insufficient: "رصيدك {type} للسنة {year} غير كاف (المتبقي {remaining})",
                low_balance: "تنبيه: رصيدك الاعتيادي المتبقي {days} أيام فقط.",
                not_working_day: "التاريخ ليس يوم عمل",
                permission_weekly_limit: "لديك أذن مسجّل في نفس الأسبوع. مرة واحدة فقط أسبوعياً.",
                permission_added: "تم تسجيل الأذن", holiday_added: "تمت إضافة العطلة",
                holiday_exists: "هذا التاريخ مسجّل كعطلة مسبقاً",
                request_submitted: "تم تقديم الطلب بانتظار الموافقة",
                request_approved: "تم اعتماد الطلب بنجاح",
                request_rejected: "تم رفض الطلب",
                self_approved: "تم تسجيل الإجازة مباشرة",
                note_optional: "ملاحظة (اختياري):", reject_reason: "سبب الرفض (اختياري):",
                ok: "موافق", yes: "نعم", no: "لا", alert: "تنبيه", confirm: "تأكيد",
                error: "خطأ", success: "نجاح", info: "معلومة", no_data: "لا توجد بيانات",
                lang_changed: "تم تغيير اللغة", hijri_enabled: "تم تفعيل التقويم الهجري",
                hijri_disabled: "تم إلغاء التقويم الهجري", no_whatsapp_number: "لم يتم تعيين رقم واتساب",
                admin_dashboard: "لوحة المشرف", admin_employees: "الموظفون",
                admin_employee_data: "بيانات الموظفين",
                admin_reports: "التقارير", admin_settings: "إعدادات متقدمة",
                quick_stats: "إحصائيات سريعة",
                customize_shortcuts: "⌨️ تخصيص اختصارات لوحة المفاتيح",
                reset_shortcuts: "↺ إعادة للافتراضي",
                shortcut_edit_hint: "اضغط على أي اختصار لتحريره، ثم اضغط تركيبة المفاتيح الجديدة.",
                shortcut_hint_text: "اضغط Ctrl + / لعرض كل اختصارات لوحة المفاتيح، أو اضغط أيقونة ⌨️ في الأعلى.",
                shortcut_saved: "تم حفظ الاختصار",
                shortcut_conflict: "الاختصار مستخدم في وظيفة أخرى",
                shortcuts_reset: "تمت إعادة الاختصارات للافتراضي",
                recording_shortcut: "🎯 اضغط تركيبة المفاتيح الجديدة...",
                press_keys: "اضغط المفاتيح...",
                restored_location: "تم استرجاع آخر موقع لك في التطبيق",
                keyboard_shortcuts: "⌨️ اختصارات لوحة المفاتيح",
                shortcut_col: "الاختصار", action_col: "الوظيفة",
                session_settings: "⏱️ إعدادات الجلسة",
                enable_session_timeout: "تفعيل انتهاء الجلسة التلقائي",
                session_duration: "مدة الجلسة (دقائق):",
                warning_before: "التنبيه قبل الانتهاء (دقائق):",
                auto_backup_settings: "🔄 النسخ الاحتياطي التلقائي",
                enable_auto_backup: "تفعيل النسخ الاحتياطي التلقائي",
                backup_frequency: "التكرار:",
                freq_daily: "يومياً", freq_weekly: "أسبوعياً", freq_hourly: "كل ساعة",
                backup_now: "نسخ الآن",
                view_backups: "📂 عرض النسخ المحفوظة",
                download_latest: "⬇️ تحميل أحدث نسخة",
                session_warning_title: "⚠️ جلستك على وشك الانتهاء",
                session_warning_msg: "سيتم تسجيل خروجك تلقائياً خلال",
                seconds: "ثانية",
                extend_session: "🔄 تمديد الجلسة",
                session_extended: "تم تمديد الجلسة",
                session_expired: "تم تسجيل الخروج تلقائياً لانتهاء مدة الجلسة",
                auto_backup_enabled: "تم تفعيل النسخ التلقائي",
                auto_backup_disabled: "تم إيقاف النسخ التلقائي",
                backup_created: "تم إنشاء نسخة احتياطية",
                backup_failed: "فشل النسخ الاحتياطي",
                no_backups: "لا توجد نسخ احتياطية محفوظة",
                backups_title: "📂 النسخ الاحتياطية المحفوظة",
                restore_confirm: "سيتم استبدال جميع البيانات الحالية بهذه النسخة. هل أنت متأكد؟",
                restored_success: "تم الاسترجاع بنجاح",
                deleted: "تم الحذف",
                backup_deleted: "حذف هذه النسخة؟",
                backup_status: "الحالة",
                backup_last_auto: "آخر نسخة تلقائية",
                backup_saved_count: "النسخ المحفوظة",
                backup_enabled: "✅ مفعّل",
                backup_disabled_state: "⭕ معطّل",
                backup_none: "لا يوجد",
                backup_auto_label: "تلقائي",
                backup_manual_label: "يدوي",
                users_label: "الموظفون",
                leaves_label: "الإجازات",
                latest_downloaded: "تم تحميل أحدث نسخة"
            }
        },
        en: {
            translation: {
                app_name: "HR Department", app_university: "Alexandria University",
                main_menu: "Main Menu",
                group_user: "👤 User", group_admin: "🛡️ Admin", group_general: "⚙️ General",
                settings_label: "Settings", backup_label: "Backup & Import",
                login: "Login", username: "Username", password: "Password",
                enter: "Enter", create_account: "Create New Account", new_user: "New User",
                name: "Name", birthdate: "Birthdate", register: "Register",
                saturday_off: "Saturday Off",
                user_panel: "User Panel", age: "Age", years: "years",
                allocated_regular: "Allocated Regular", remaining_regular: "Remaining Regular",
                remaining_casual: "Remaining Casual", remaining_sick: "Remaining Sick",
                unlimited_types: "Unlimited: Maternity, Childcare, Unpaid",
                edit_my_data: "Edit My Data", delete_my_account: "Delete My Account",
                manage_users: "Manage Users", add: "Add", update: "Update",
                cancel: "Cancel", all_users: "All Users", toggle_list: "Toggle List",
                new_vacation: "New Leave Request", vacation_type: "Leave Type",
                regular: "Regular", casual: "Casual", sick: "Sick",
                maternity: "Maternity", childcare: "Childcare", unpaid: "Unpaid",
                add_range: "Add Range (From - To)", add_range_btn: "Add Range",
                add_single_dates: "Or Add Single Dates", add_another_date: "+ Another Date",
                submit_vacation: "📨 Submit Leave Request",
                notifications: "🔔 Notifications", nav_notifications: "Notifications",
                notifications_title: "Notifications", mark_all_read: "Mark all as read",
                clear_read_notifications: "Clear read notifications", no_notifications: "No notifications.",
                notification_new_request_title: "New leave request",
                notification_new_request: "{username} submitted a {leaveType} leave request.",
                notification_request_approved_title: "Leave request approved",
                notification_request_approved: "Your {leaveType} leave request was approved.",
                notification_request_rejected_title: "Leave request rejected",
                notification_request_rejected: "Your {leaveType} leave request was rejected.",
                notification_request_cancelled_title: "Leave request cancelled",
                notification_request_cancelled: "{username} cancelled a {leaveType} leave request.",
                notification_user_registered_title: "New employee registered",
                notification_user_registered: "{username} created a new account.",
                notification_new_permission_title: "New permission",
                notification_new_permission: "{username} submitted a {permissionLabel} request for {date}.",
                notification_new_mission_title: "New mission",
                notification_new_mission: "{username} submitted a mission request for {date}.",
                notification_permission_approved_title: "Permission or mission request approved",
                notification_permission_approved: "Your {permissionLabel} request for {date} was approved.",
                notification_permission_rejected_title: "Permission or mission request rejected",
                notification_permission_rejected: "Your {permissionLabel} request for {date} was rejected.",
                notification_permission_cancelled_title: "Permission or mission request cancelled",
                notification_permission_cancelled: "{username} cancelled a {permissionLabel} request for {date}.",
                notification_holiday_added_title: "Holiday added",
                notification_holiday_added: "Holiday ({holidayType}) “{holidayName}” was added for {date}.",
                notification_holiday_updated_title: "Holiday updated",
                notification_holiday_updated: "Holiday ({holidayType}) “{holidayName}” was updated to {date}.",
                notification_holiday_deleted_title: "Holiday removed",
                notification_holiday_deleted: "Holiday ({holidayType}) “{holidayName}” on {date} was removed.",
                notification_unknown_title: "Notification",
                notification_unknown_message: "You have a new notification.",
                notification_review_note: "Supervisor note: {note}",
                notification_open: "View", notification_mark_read: "Mark as read",
                notification_delete: "Delete", notification_unread_count: "{count} unread",
                notification_sound: "🔔 Notification Sound",
                notification_sound_on_btn: "🔔 Sound: On",
                notification_sound_off_btn: "🔇 Sound: Muted",
                test_notification_sound: "🔊 Test Sound",
                notification_sound_enabled: "Notification sound enabled",
                notification_sound_disabled: "Notification sound muted",
                notification_sound_tested: "Notification sound played",
                permission_request_submitted: "Permission request sent for approval",
                mission_request_submitted: "Mission request sent for approval",
                pending_permissions_title: "Pending permission and mission requests",
                no_pending_permissions: "No permission or mission requests are awaiting review.",
                permission_status: "Status",
                my_requests: "📋 My Requests", all_requests: "All Leave Requests", nav_my_requests: "My Requests", pending_requests: "⏳ Pending Approval",
                permissions: "⏰ Permissions (2 Hours - Once Weekly)", nav_permissions: "Permissions (2 Hours - Once Weekly)",
                permission_type: "Permission Type", permission_two_hours: "Permission (2 hours)",
                permission_session: "Permission Time", mission: "Official Missions",
                mission_date_range: "Mission Range (From - To)", from_date: "From date", to_date: "To date",
                add_mission_range: "Add Mission Range", mission_added: "Mission recorded",
                full_day: "Full day", no_working_dates: "No working days in this range",
                morning: "Morning", evening: "Evening",
                permission_date: "Permission Date", submit_permission: "Submit Request",
                my_permissions: "My Permissions", date: "Date", type: "Type",
                all_types: "All Types",
                duration: "Duration", delete: "Delete", two_hours: "2 Hours",
                holidays: "🎉 Manage Public Holidays", holiday_name: "Holiday Name",
                nav_holidays: "Official & Emergency Holidays",
                employee_holidays_title: "🎉 Official & Emergency Holidays",
                holidays_total_count: "Total Holidays",
                holidays_official_count: "Official Holidays",
                holidays_emergency_count: "Emergency Holidays",
                holiday_date: "Date", no_holidays: "No holidays",
                holiday_kind: "Holiday type", official_holiday: "Official holiday",
                emergency_holiday: "Emergency holiday", holiday_reason: "Emergency reason",
                holiday_reason_label: "Reason: {reason}", edit_holiday: "Edit",
                update_holiday: "Save changes", cancel_edit: "Cancel edit",
                holiday_updated: "Holiday updated", holiday_not_found: "This holiday no longer exists",
                audit_log: "📜 Audit Log", clear_log: "Clear Log",
                filter_audit: "Filter (username / action)",
                datetime: "Date & Time", actor: "Actor", event: "Event", details: "Details",
                vacation_log: "Leave History", fiscal_year: "Fiscal Year", all_years: "All",
                undo: "↩ Undo", redo: "↪ Redo", save: "💾 Save",
                export_excel: "📊 Excel", export_pdf: "📄 PDF", save_as: "📁 JSON",
                import: "📂 Import", logout: "🚪 Logout", nav_logout: "Logout",
                search_user: "Search User", search: "Search",
                reports: "📊 Reports & Statistics", nav_reports: "Reports & Statistics", print_report: "🖨️ Print Report",
                type_distribution: "Leave Type Distribution", monthly_vacations: "Monthly Leaves",
                report_total_days: "Total Leave Days", report_employee_count: "Employees", report_type_count: "Leave Types",
                no_report_data: "No vacations match these filters.",
                yearly_accumulation: "📈 Leave Accumulation by Fiscal Year",
                admin_summary: "👥 Employee Summary", print_summary: "🖨️ Print Summary",
                total_users: "Total Employees", total_vacations: "Approved Leaves",
                pending_count: "Pending", total_permissions: "Total Permissions",
                all_employees: "All Employees",
                calendar_year: "Calendar Year", month: "Month", all_months: "All Months",
                monthly_employee_report: "Monthly Employee Leave Report", other_leave_types: "Other Types",
                top_users: "🏆 Top Employees by Leave Usage",
                rank: "#", employee: "Employee", total_days: "Total Days",
                detailed_balances: "📋 Detailed Balances",
                search_by_name: "Search by name",
                th_alloc_regular: "Reg. (Alloc)", th_used_regular: "Reg. (Used)", th_remain_regular: "Reg. (Left)",
                th_used_casual: "Casual (Used)", th_remain_casual: "Casual (Left)",
                th_used_sick: "Sick (Used)", th_remain_sick: "Sick (Left)",
                th_perms: "Perms",
                export_settings: "⚙️ Export Settings", import_settings: "📥 Import Settings",
                enable_hijri: "📅 Hijri Calendar", whatsapp_notify: "📱 WhatsApp Notification",
                whatsapp_number: "WhatsApp Number (optional)", save_number: "Save Number",
                whatsapp_hint: "When a leave request is approved or rejected, WhatsApp will open with a ready message.",
                whatsapp_note: "⚠️ Enter number in international format without + or 00.",
                pending: "Pending", approved: "Approved", rejected: "Rejected",
                request_submitted_at: "Submitted at", review_note: "📝 Supervisor note",
                cancel_request: "Cancel Request", approve: "✅ Approve", reject: "❌ Reject",
                days_count: "days", no_requests: "No previous requests.",
                no_pending: "No pending requests.",
                saved: "Saved successfully", imported: "Imported successfully",
                invalid_file: "Invalid file", enter_all_fields: "Fill all fields",
                user_exists: "Username already exists", user_not_found: "User not found.",
                wrong_credentials: "Wrong username or password",
                registered: "Registered successfully. You can login now.",
                birthdate_future: "Birthdate cannot be in the future",
                select_dates: "Select start and end dates",
                end_before_start: "End date is before start date",
                add_at_least_one: "Add at least one date",
                date_conflict: "Date {date} already registered.",
                balance_insufficient: "Your {type} balance for year {year} is insufficient (remaining {remaining})",
                low_balance: "Warning: Your remaining regular balance is only {days} days.",
                not_working_day: "Not a working day",
                permission_weekly_limit: "You already have a permission this week. Only once weekly.",
                permission_added: "Permission registered", holiday_added: "Holiday added",
                holiday_exists: "Date already a holiday",
                request_submitted: "Request submitted for approval",
                request_approved: "Request approved",
                request_rejected: "Request rejected",
                self_approved: "Leave registered directly",
                note_optional: "Note (optional):", reject_reason: "Rejection reason (optional):",
                ok: "OK", yes: "Yes", no: "No", alert: "Alert", confirm: "Confirm",
                error: "Error", success: "Success", info: "Info", no_data: "No data",
                lang_changed: "Language changed", hijri_enabled: "Hijri calendar enabled",
                hijri_disabled: "Hijri calendar disabled", no_whatsapp_number: "No WhatsApp number set",
                admin_dashboard: "Admin Dashboard", admin_employees: "Employees",
                admin_employee_data: "Employee Data",
                admin_reports: "Reports", admin_settings: "Advanced Settings",
                quick_stats: "Quick Stats",
                customize_shortcuts: "⌨️ Customize Keyboard Shortcuts",
                reset_shortcuts: "↺ Reset to Default",
                shortcut_edit_hint: "Click any shortcut to edit, then press the new key combination.",
                shortcut_hint_text: "Press Ctrl + / to show all shortcuts, or click the ⌨️ icon above.",
                shortcut_saved: "Shortcut saved",
                shortcut_conflict: "Shortcut is used by another action",
                shortcuts_reset: "Shortcuts reset to defaults",
                recording_shortcut: "🎯 Press the new key combination...",
                press_keys: "Press keys...",
                restored_location: "Restored your last location",
                keyboard_shortcuts: "⌨️ Keyboard Shortcuts",
                shortcut_col: "Shortcut", action_col: "Action",
                session_settings: "⏱️ Session Settings",
                enable_session_timeout: "Enable automatic session timeout",
                session_duration: "Session duration (minutes):",
                warning_before: "Warning before expiry (minutes):",
                auto_backup_settings: "🔄 Automatic Backup",
                enable_auto_backup: "Enable automatic backup",
                backup_frequency: "Frequency:",
                freq_daily: "Daily", freq_weekly: "Weekly", freq_hourly: "Hourly",
                backup_now: "Backup Now",
                view_backups: "📂 View Saved Backups",
                download_latest: "⬇️ Download Latest",
                session_warning_title: "⚠️ Session About to Expire",
                session_warning_msg: "You will be logged out automatically in",
                seconds: "seconds",
                extend_session: "🔄 Extend Session",
                session_extended: "Session extended",
                session_expired: "You were logged out due to session timeout",
                auto_backup_enabled: "Auto backup enabled",
                auto_backup_disabled: "Auto backup disabled",
                backup_created: "Backup created",
                backup_failed: "Backup failed",
                no_backups: "No backups saved",
                backups_title: "📂 Saved Backups",
                restore_confirm: "All current data will be replaced. Are you sure?",
                restored_success: "Restored successfully",
                deleted: "Deleted",
                backup_deleted: "Delete this backup?",
                backup_status: "Status",
                backup_last_auto: "Last auto backup",
                backup_saved_count: "Saved backups",
                backup_enabled: "✅ Enabled",
                backup_disabled_state: "⭕ Disabled",
                backup_none: "None",
                backup_auto_label: "Auto",
                backup_manual_label: "Manual",
                users_label: "Users",
                leaves_label: "Leaves",
                latest_downloaded: "Latest backup downloaded"
            }
        }
    };

    function t(key, vars = {}) {
        let str = TRANSLATIONS[currentLang].translation[key] || key;
        Object.keys(vars).forEach(k => { str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), vars[k]); });
        return str;
    }

    function initI18n() {
        applyTranslations();
    }

    function applyTranslations() {
        document.body.classList.toggle('lang-en', currentLang === 'en');
        document.documentElement.lang = currentLang;
        document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';

        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.dataset.i18n;
            if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                el.placeholder = t(key);
            } else {
                el.textContent = t(key);
            }
        });

        const darkBtn = document.getElementById('dark-mode-toggle');
        if (darkBtn) darkBtn.textContent = darkMode ? '☀️' : '🌙';

        if (monthlyChartInstance) {
            monthlyChartInstance.data.labels = currentLang === 'ar'
                ? ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']
                : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            monthlyChartInstance.update();
        }

        renderShortcutsEditor();
        updateBackupStatus();
        updateNotificationSoundControls();

        if (currentUser) refreshUI();
    }

    function toggleLanguage() {
        currentLang = currentLang === 'ar' ? 'en' : 'ar';
        localStorage.setItem('lang', currentLang);
        applyTranslations();
        showToast(t('lang_changed'), 'success');
    }

    // ====================== نظام النوافذ المنبثقة ======================
    function showModal({ title = '', message = '', icon = '', input = false,
                         defaultValue = '', okText = 'موافق', cancelText = 'إلغاء',
                         showCancel = false, okClass = 'btn-primary',
                         onRender = null, closeOnOk = true, closeOnCancel = true }) {
        return new Promise((resolve) => {
            const root = document.getElementById('modal-root');
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            const inputHTML = input
                ? `<input type="text" class="modal-input" value="${String(defaultValue).replace(/"/g,'&quot;')}">`
                : '';
            overlay.innerHTML = `
                <div class="modal-box" role="dialog" aria-modal="true">
                    ${icon ? `<div class="modal-icon">${icon}</div>` : ''}
                    ${title ? `<div class="modal-title">${title}</div>` : ''}
                    ${message ? `<div class="modal-message">${message}</div>` : ''}
                    ${inputHTML}
                    <div class="modal-actions">
                        ${showCancel ? `<button class="btn btn-secondary modal-cancel">${cancelText}</button>` : ''}
                        <button class="btn ${okClass} modal-ok">${okText}</button>
                    </div>
                </div>`;
            root.appendChild(overlay);
            requestAnimationFrame(() => overlay.classList.add('show'));

            const inputEl = overlay.querySelector('.modal-input');
            if (inputEl) setTimeout(() => { inputEl.focus(); inputEl.select(); }, 100);

            const close = (value) => {
                overlay.classList.remove('show');
                setTimeout(() => { overlay.remove(); resolve(value); }, 200);
            };
            overlay.querySelector('.modal-ok').addEventListener('click', () => {
                if (closeOnOk) close(input ? inputEl.value : true);
            });
            const cancelBtn = overlay.querySelector('.modal-cancel');
            if (cancelBtn) cancelBtn.addEventListener('click', () => {
                if (closeOnCancel) close(input ? null : false);
            });
            overlay.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && showCancel && closeOnCancel) {
                    e.stopPropagation();
                    close(input ? null : false);
                }
            });
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay && showCancel && closeOnCancel) close(input ? null : false);
            });

            if (onRender) onRender(overlay, close);
        });
    }

    const showAlert = (message, title = null, icon = 'ℹ️') =>
        showModal({ title: title || t('alert'), message, icon, okText: t('ok') });

    const showConfirm = (message, title = null, icon = '❓', okClass = 'btn-danger') =>
        showModal({ title: title || t('confirm'), message, icon, showCancel: true,
                    okText: t('yes'), cancelText: t('no'), okClass });

    const showPrompt = (message, defaultValue = '', title = null, icon = '✏️') =>
        showModal({ title: title || '', message, icon, input: true, defaultValue,
                    showCancel: true, okText: t('ok'), cancelText: t('cancel') });

    // ====================== الإشعارات (Toast) ======================
    function showToast(message, type = 'info', duration = 4000) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        const icons = { info: 'ℹ️', success: '✅', warning: '⚠️', error: '❌' };
        toast.innerHTML = `<span class="toast-icon">${icons[type] || ''}</span><span>${message}</span>`;
        container.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add('show'));
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        }, duration);
    }

    function showNotification(msg) { showToast(msg, 'warning', 8000); }

    // ====================== المؤشر البصري (HUD) ======================
    function showNavHud(icon, title, subtitle = '') {
        const hud = document.getElementById('nav-hud');
        if (!hud) return;
        hud.querySelector('.nav-hud-icon').textContent = icon;
        hud.querySelector('.nav-hud-title').textContent = title;
        hud.querySelector('.nav-hud-subtitle').textContent = subtitle;
        hud.setAttribute('aria-hidden', 'false');
        hud.classList.add('show');

        if (navHudTimer) clearTimeout(navHudTimer);
        navHudTimer = setTimeout(() => {
            hud.classList.remove('show');
            hud.setAttribute('aria-hidden', 'true');
        }, 1200);
    }

    // ====================== دوال مساعدة ======================
    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function getWorkDays() {
        const base = [0, 1, 2, 3, 4];
        if (!saturdayOff) base.push(6);
        return base;
    }

    function calculateAge(birthdate) {
        const today = new Date();
        const b = new Date(birthdate);
        let age = today.getFullYear() - b.getFullYear();
        if (today < new Date(b.setFullYear(today.getFullYear()))) age--;
        return age;
    }

    function isWorkingDay(dateStr) {
        const d = new Date(dateStr);
        const day = d.getDay();
        const workDays = getWorkDays();
        return workDays.includes(day) && !holidays.some(h => h.date === dateStr);
    }

    function getAllocatedDays(birthdate) {
        return calculateAge(birthdate) >= 50 ? 45 : 30;
    }

    function getWeekKey(dateStr) {
        const d = new Date(dateStr);
        const day = d.getDay();
        const diff = (day + 1) % 7;
        const weekStart = new Date(d);
        weekStart.setDate(d.getDate() - diff);
        return weekStart.toISOString().slice(0, 10);
    }

    // ====================== السنة المالية ======================
    function getFiscalYear(dateStr) {
        const d = new Date(dateStr);
        const year = d.getFullYear();
        const month = d.getMonth();
        return month >= 6 ? year : year - 1;
    }
    function getFiscalYearLabel(fy) { return `${fy} - ${fy + 1}`; }

    function getAvailableFiscalYears() {
        const years = new Set();
        vacations.forEach(v => years.add(getFiscalYear(v.date)));
        requests.forEach(r => r.dates.forEach(d => years.add(getFiscalYear(d))));
        permissions.forEach(p => years.add(getFiscalYear(p.date)));
        years.add(getFiscalYear(new Date().toISOString().slice(0, 10)));
        return Array.from(years).sort((a, b) => b - a);
    }

    function populateFiscalYearFilter(selectElement, selectedValue) {
        if (!selectElement) return;
        const available = getAvailableFiscalYears();
        selectElement.innerHTML = `<option value="all">${t('all_years')}</option>`;
        available.forEach(fy => {
            const option = document.createElement('option');
            option.value = fy;
            option.textContent = getFiscalYearLabel(fy);
            selectElement.appendChild(option);
        });
        selectElement.value = selectedValue;
    }

    function filterVacationsByYear(year) {
        if (year === 'all') return vacations;
        return vacations.filter(v => getFiscalYear(v.date) === Number(year));
    }

    // ====================== الهجري ======================
    function toHijri(dateStr) {
        try {
            const [year, month, day] = dateStr.split('-').map(Number);
            const date = new Date(year, month - 1, day, 12);
            const parts = new Intl.DateTimeFormat('en-u-ca-islamic', {
                day: 'numeric', month: 'numeric', year: 'numeric'
            }).formatToParts(date);
            const hijri = Object.fromEntries(parts
                .filter(part => ['day', 'month', 'year'].includes(part.type))
                .map(part => [part.type, part.value]));
            return `${hijri.day}/${hijri.month}/${hijri.year} هـ`;
        } catch { return ''; }
    }

    function applyHijri(enabled) {
        hijriEnabled = enabled;
        localStorage.setItem('hijriEnabled', enabled ? '1' : '0');
        reinitAllFlatpickr();
        showToast(enabled ? t('hijri_enabled') : t('hijri_disabled'), 'info');
    }

    // ====================== Undo/Redo ======================
    function pushState() {
        undoStack.push({
            users: JSON.parse(JSON.stringify(users)),
            vacations: JSON.parse(JSON.stringify(vacations)),
            requests: JSON.parse(JSON.stringify(requests)),
            notifications: JSON.parse(JSON.stringify(notifications)),
            permissions: JSON.parse(JSON.stringify(permissions)),
            holidays: JSON.parse(JSON.stringify(holidays))
        });
        if (redoStack.length > 0) redoStack = [];
    }

    async function saveData() {
        await storage.setItem('users', users);
        await storage.setItem('vacations', vacations);
        await storage.setItem('requests', requests);
        await storage.setItem('notifications', notifications);
        await storage.setItem('permissions', permissions);
        await storage.setItem('holidays', holidays);
        await storage.setItem('auditLog', auditLog);
        if (syncChannel) {
            try { syncChannel.postMessage({ type: 'data-updated', source: TAB_SYNC_ID }); } catch {}
        }
    }

    function activeNotificationRecipient() {
        if (!currentUser) return null;
        return isAdmin ? ADMIN_USERNAME : currentUser;
    }

    function syncKnownUnreadNotifications() {
        knownUnreadNotificationIds = new Set(
            visibleNotifications().filter(n => !n.readAt).map(n => n.id)
        );
    }

    function getNotificationAudioContext() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!notificationAudioCtx) {
            try { notificationAudioCtx = new AudioCtx(); } catch { return null; }
        }
        return notificationAudioCtx;
    }

    function unlockNotificationAudio() {
        const ctx = getNotificationAudioContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
    }

    function getNotificationSoundKind(type, params = {}) {
        if (params && params.holidayKind === 'emergency') return 'urgent';
        if (type === 'request_rejected' || type === 'permission_rejected') return 'urgent';
        return 'default';
    }

    function scheduleChimeTones(ctx, kind = 'default') {
        const now = ctx.currentTime;
        const notes = kind === 'urgent'
            ? [
                { freq: 784, start: 0, duration: 0.14, type: 'triangle' },
                { freq: 987.77, start: 0.16, duration: 0.16, type: 'triangle' },
                { freq: 784, start: 0.34, duration: 0.2, type: 'triangle' }
            ]
            : [
                { freq: 587.33, start: 0, duration: 0.13, type: 'sine' },
                { freq: 880, start: 0.14, duration: 0.22, type: 'sine' }
            ];
        notes.forEach(({ freq, start, duration, type }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, now + start);
            gain.gain.setValueAtTime(0.0001, now + start);
            gain.gain.exponentialRampToValueAtTime(0.16, now + start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + start);
            osc.stop(now + start + duration + 0.02);
        });
    }

    function playNotificationSound(kind = 'default', force = false) {
        if (!force && !notificationSoundEnabled) return false;
        const ctx = getNotificationAudioContext();
        if (!ctx) return false;
        try {
            if (ctx.state === 'suspended') {
                ctx.resume().then(() => scheduleChimeTones(ctx, kind)).catch(() => {});
            } else {
                scheduleChimeTones(ctx, kind);
            }
            const bellBtn = document.getElementById('notifications-button');
            if (bellBtn && !bellBtn.hidden) {
                bellBtn.classList.remove('sound-pulse');
                void bellBtn.offsetWidth;
                bellBtn.classList.add('sound-pulse');
            }
            return true;
        } catch {
            return false;
        }
    }

    function playSoundForUnreadList(unreadList) {
        if (!unreadList || unreadList.length === 0) return;
        const hasUrgent = unreadList.some(n => getNotificationSoundKind(n.type, n.params) === 'urgent');
        playNotificationSound(hasUrgent ? 'urgent' : 'default');
    }

    function updateNotificationSoundControls() {
        const toggle = document.getElementById('notification-sound-toggle');
        if (toggle) toggle.checked = notificationSoundEnabled;
        const quickBtn = document.getElementById('toggle-notification-sound');
        if (quickBtn) {
            quickBtn.textContent = t(notificationSoundEnabled ? 'notification_sound_on_btn' : 'notification_sound_off_btn');
            quickBtn.setAttribute('aria-pressed', String(notificationSoundEnabled));
        }
    }

    function applyNotificationSound(enabled, showFeedback = true) {
        notificationSoundEnabled = Boolean(enabled);
        localStorage.setItem('notificationSoundEnabled', notificationSoundEnabled ? '1' : '0');
        updateNotificationSoundControls();
        if (showFeedback) {
            showToast(t(notificationSoundEnabled ? 'notification_sound_enabled' : 'notification_sound_disabled'), 'info');
            if (notificationSoundEnabled) playNotificationSound('default', true);
        }
    }

    async function syncFromStorage() {
        const [storedUsers, storedVacations, storedRequests, storedNotifications,
            storedPermissions, storedHolidays, storedAuditLog] = await Promise.all([
            storage.getItem('users'),
            storage.getItem('vacations'),
            storage.getItem('requests'),
            storage.getItem('notifications'),
            storage.getItem('permissions'),
            storage.getItem('holidays'),
            storage.getItem('auditLog')
        ]);
        if (storedUsers) users = storedUsers;
        if (Array.isArray(storedVacations)) vacations = storedVacations;
        if (Array.isArray(storedRequests)) requests = storedRequests;
        if (Array.isArray(storedNotifications)) notifications = storedNotifications;
        if (Array.isArray(storedPermissions)) permissions = storedPermissions;
        if (Array.isArray(storedHolidays)) holidays = storedHolidays;
        if (Array.isArray(storedAuditLog)) auditLog = storedAuditLog;

        if (!currentUser) return;
        const newlyArrived = visibleNotifications().filter(
            n => !n.readAt && !knownUnreadNotificationIds.has(n.id)
        );
        syncKnownUnreadNotifications();
        reinitAllFlatpickr();
        await refreshUI();
        if (newlyArrived.length > 0) {
            playSoundForUnreadList(newlyArrived);
        }
    }

    function addNotification(recipient, type, params = {}, requestId = null) {
        const entry = {
            id: generateId(),
            recipient,
            type,
            params,
            requestId,
            createdAt: new Date().toISOString(),
            readAt: null
        };
        notifications.unshift(entry);
        if (notifications.length > 1000) notifications = notifications.slice(0, 1000);
        if (recipient === activeNotificationRecipient()) {
            knownUnreadNotificationIds.add(entry.id);
            playNotificationSound(getNotificationSoundKind(type, params));
        }
    }

    function notifyEmployees(type, params) {
        Object.keys(users).filter(username => username !== ADMIN_USERNAME).forEach(username => {
            addNotification(username, type, params);
        });
    }

    function notificationTextKeys(type) {
        const keys = {
            new_request: ['notification_new_request_title', 'notification_new_request'],
            request_approved: ['notification_request_approved_title', 'notification_request_approved'],
            request_rejected: ['notification_request_rejected_title', 'notification_request_rejected'],
            request_cancelled: ['notification_request_cancelled_title', 'notification_request_cancelled'],
            user_registered: ['notification_user_registered_title', 'notification_user_registered'],
            new_permission: ['notification_new_permission_title', 'notification_new_permission'],
            new_mission: ['notification_new_mission_title', 'notification_new_mission'],
            permission_approved: ['notification_permission_approved_title', 'notification_permission_approved'],
            permission_rejected: ['notification_permission_rejected_title', 'notification_permission_rejected'],
            permission_cancelled: ['notification_permission_cancelled_title', 'notification_permission_cancelled'],
            holiday_added: ['notification_holiday_added_title', 'notification_holiday_added'],
            holiday_updated: ['notification_holiday_updated_title', 'notification_holiday_updated'],
            holiday_deleted: ['notification_holiday_deleted_title', 'notification_holiday_deleted']
        };
        return keys[type] || ['notification_unknown_title', 'notification_unknown_message'];
    }

    function visibleNotifications() {
        const recipient = isAdmin ? ADMIN_USERNAME : currentUser;
        return notifications.filter(notification => notification.recipient === recipient)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    function updateNotificationsBadge() {
        const button = document.getElementById('notifications-button');
        const badge = document.getElementById('notifications-badge');
        const navBadge = document.getElementById('notifications-nav-badge');
        const unreadCount = visibleNotifications().filter(notification => !notification.readAt).length;
        if (button) {
            button.hidden = !currentUser;
            button.title = t('notifications');
            button.setAttribute('aria-label', t('notifications'));
        }
        [badge, navBadge].forEach(element => {
            if (!element) return;
            element.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
            element.hidden = unreadCount === 0;
            if (element === navBadge) element.style.display = unreadCount ? 'inline-block' : 'none';
            element.title = t('notification_unread_count', { count: unreadCount });
        });
    }

    function renderNotifications() {
        const container = document.getElementById('notifications-list');
        if (!container || !currentUser) return;
        container.replaceChildren();
        const items = visibleNotifications();
        if (items.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'notification-list-meta';
            empty.textContent = t('no_notifications');
            container.appendChild(empty);
            updateNotificationsBadge();
            return;
        }

        items.forEach(notification => {
            const [titleKey, messageKey] = notificationTextKeys(notification.type);
            const item = document.createElement('article');
            item.className = `notification-list-item${notification.readAt ? '' : ' unread'}`;

            const titleRow = document.createElement('div');
            titleRow.className = 'notification-list-title';
            if (!notification.readAt) {
                const dot = document.createElement('span');
                dot.className = 'notification-unread-dot';
                dot.setAttribute('aria-label', t('notification_unread_count', { count: 1 }));
                titleRow.appendChild(dot);
            }
            const title = document.createElement('strong');
            title.textContent = t(titleKey);
            titleRow.appendChild(title);

            const message = document.createElement('p');
            message.className = 'notification-list-message';
            const messageParams = { ...(notification.params || {}) };
            const leaveTypeKeys = {
                'اعتيادية': 'regular',
                'عارضة': 'casual',
                'مرضية': 'sick',
                'وضع': 'maternity',
                'رعاية طفل': 'childcare',
                'غير مدفوعة': 'unpaid'
            };
            if (leaveTypeKeys[messageParams.leaveType]) {
                messageParams.leaveType = t(leaveTypeKeys[messageParams.leaveType]);
            }
            if (notification.type === 'new_permission' && !messageParams.permissionKind) {
                messageParams.permissionKind = 'permission';
            }
            if (messageParams.permissionKind) {
                const permissionLabel = t(messageParams.permissionKind === 'mission' ? 'mission' : 'permission_two_hours');
                const sessionLabel = messageParams.session === 'صباحي'
                    ? t('morning')
                    : messageParams.session === 'مسائي' ? t('evening') : '';
                messageParams.permissionLabel = sessionLabel
                    ? `${permissionLabel} - ${sessionLabel}`
                    : permissionLabel;
            }
            if (messageParams.holidayKind) {
                messageParams.holidayType = t(messageParams.holidayKind === 'emergency' ? 'emergency_holiday' : 'official_holiday');
            }
            message.textContent = t(messageKey, messageParams);
            item.append(titleRow, message);

            if (notification.params && notification.params.reason) {
                const reason = document.createElement('div');
                reason.className = 'notification-list-note';
                reason.textContent = t('holiday_reason_label', { reason: notification.params.reason });
                item.appendChild(reason);
            }
            if (notification.params && notification.params.note) {
                const note = document.createElement('div');
                note.className = 'notification-list-note';
                note.textContent = t('notification_review_note', { note: notification.params.note });
                item.appendChild(note);
            }

            const meta = document.createElement('div');
            meta.className = 'notification-list-meta';
            const createdAt = new Date(notification.createdAt);
            meta.textContent = Number.isNaN(createdAt.getTime())
                ? notification.createdAt
                : createdAt.toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US');
            item.appendChild(meta);

            const actions = document.createElement('div');
            actions.className = 'notification-list-actions';
            const openButton = document.createElement('button');
            openButton.type = 'button';
            openButton.className = 'btn btn-primary btn-sm';
            openButton.textContent = t('notification_open');
            openButton.addEventListener('click', async () => {
                await markNotificationRead(notification.id);
                let target = 'my-requests';
                if (isAdmin) {
                    if (notification.type === 'user_registered') target = 'admin-employees';
                    else if (notification.type.startsWith('holiday_')) target = 'admin-settings';
                    else if (['new_permission', 'new_mission', 'permission_approved', 'permission_rejected',
                        'permission_cancelled'].includes(notification.type))
                        target = 'permissions';
                    else target = 'admin-dashboard';
                } else if (notification.type.startsWith('holiday_')) target = 'holidays';
                navigateTo(target);
            });
            actions.appendChild(openButton);

            if (!notification.readAt) {
                const readButton = document.createElement('button');
                readButton.type = 'button';
                readButton.className = 'btn btn-secondary btn-sm';
                readButton.textContent = t('notification_mark_read');
                readButton.addEventListener('click', () => markNotificationRead(notification.id));
                actions.appendChild(readButton);
            }

            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'btn btn-danger btn-sm';
            deleteButton.textContent = t('notification_delete');
            deleteButton.addEventListener('click', () => deleteNotification(notification.id));
            actions.appendChild(deleteButton);
            item.appendChild(actions);
            container.appendChild(item);
        });
        updateNotificationsBadge();
    }

    async function markNotificationRead(id) {
        const notification = notifications.find(item => item.id === id);
        if (!notification || notification.readAt) return;
        notification.readAt = new Date().toISOString();
        await saveData();
        renderNotifications();
    }

    async function markAllNotificationsRead() {
        const timestamp = new Date().toISOString();
        let changed = false;
        visibleNotifications().forEach(notification => {
            if (!notification.readAt) {
                notification.readAt = timestamp;
                changed = true;
            }
        });
        if (!changed) return;
        await saveData();
        renderNotifications();
    }

    async function clearReadNotifications() {
        const recipient = isAdmin ? ADMIN_USERNAME : currentUser;
        const originalLength = notifications.length;
        notifications = notifications.filter(notification =>
            notification.recipient !== recipient || !notification.readAt);
        if (notifications.length === originalLength) return;
        await saveData();
        renderNotifications();
    }

    async function deleteNotification(id) {
        notifications = notifications.filter(notification => notification.id !== id);
        await saveData();
        renderNotifications();
    }

    // ====================== سجل التدقيق ======================
    const ACTION_LABELS = {
        login: '🔑 دخول', logout: '🚪 خروج', register: '📝 تسجيل مستخدم',
        add_user: '➕ إضافة مستخدم', edit_user: '✏️ تعديل مستخدم', delete_user: '🗑️ حذف مستخدم',
        submit_request: '📨 طلب إجازة', approve_request: '✅ اعتماد طلب', reject_request: '❌ رفض طلب',
        add_permission: '⏰ إضافة أذن', delete_permission: '🗑️ حذف أذن',
        approve_permission: '✅ قبول طلب إذن/مأمورية', reject_permission: '❌ رفض طلب إذن/مأمورية',
        delete_vacation: '🗑️ حذف إجازة', add_holiday: '🎉 إضافة عطلة', edit_holiday: '✏️ تعديل عطلة',
        delete_holiday: '🗑️ حذف عطلة',
        change_setting: '⚙️ تعديل إعداد', import_data: '📥 استيراد بيانات',
        export_data: '📤 تصدير بيانات', clear_audit: '🧹 مسح السجل'
    };

    function logAction(action, details = '', actor = null) {
        auditLog.push({
            id: generateId(),
            timestamp: new Date().toISOString(),
            actor: actor || currentUser || 'system',
            action, details
        });
        if (auditLog.length > 2000) auditLog = auditLog.slice(-2000);
        storage.setItem('auditLog', auditLog);
    }

    // ====================== واتساب ======================
    function buildWhatsAppLink(phone, message) {
        const cleanPhone = phone.replace(/[^0-9]/g, '');
        return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    }

    function openWhatsApp(phone, message) {
        if (!phone) { showToast(t('no_whatsapp_number'), 'warning'); return; }
        window.open(buildWhatsAppLink(phone, message), '_blank');
    }

    function buildApprovalMessage(req) {
        const name = req.username;
        const typeMap = currentLang === 'ar'
            ? { 'اعتيادية':'اعتيادية','عارضة':'عارضة','مرضية':'مرضية','وضع':'وضع','رعاية طفل':'رعاية طفل','غير مدفوعة':'غير مدفوعة' }
            : { 'اعتيادية':'Regular','عارضة':'Casual','مرضية':'Sick','وضع':'Maternity','رعاية طفل':'Childcare','غير مدفوعة':'Unpaid' };
        const type = typeMap[req.type] || req.type;
        if (currentLang === 'ar') {
            return `مرحباً ${name}،\n\nتم *اعتماد* طلب إجازتك:\n📋 النوع: ${type}\n📅 الأيام: ${req.dates.length}\n🗓️ التواريخ: ${req.dates.join(' , ')}\n\n${req.reviewNote ? `📝 ملاحظة: ${req.reviewNote}\n\n` : ''}نتمنى لك إجازة سعيدة! 🌟`;
        }
        return `Hello ${name},\n\nYour leave request has been *APPROVED*:\n📋 Type: ${type}\n📅 Days: ${req.dates.length}\n🗓️ Dates: ${req.dates.join(' , ')}\n\n${req.reviewNote ? `📝 Note: ${req.reviewNote}\n\n` : ''}Enjoy your time off! 🌟`;
    }

    function buildRejectionMessage(req) {
        const name = req.username;
        if (currentLang === 'ar') {
            return `مرحباً ${name}،\n\nنأسف لإبلاغك بأنه تم *رفض* طلب إجازتك:\n📅 التواريخ: ${req.dates.join(' , ')}\n${req.reviewNote ? `\n📝 سبب الرفض: ${req.reviewNote}` : ''}\n\nللاستفسار، يرجى التواصل مع الإدارة.`;
        }
        return `Hello ${name},\n\nYour leave request has been *REJECTED*:\n📅 Dates: ${req.dates.join(' , ')}\n${req.reviewNote ? `\n📝 Reason: ${req.reviewNote}` : ''}\n\nPlease contact management.`;
    }

    async function sendWhatsAppNotification(phone, message) {
        if (!phone) return;
        const ok = await showConfirm(
            currentLang === 'ar'
                ? 'سيُفتح واتساب برسالة جاهزة. هل تريد المتابعة؟'
                : 'WhatsApp will open with a pre-filled message. Continue?',
            t('whatsapp_notify'), '📱', 'btn-success');
        if (ok) openWhatsApp(phone, message);
    }

    // ====================== Flatpickr ======================
    function initFlatpickr(selector) {
        const elements = (typeof selector === 'string')
            ? document.querySelectorAll(selector) : [selector];
        elements.forEach(el => {
            if (el._flatpickr) el._flatpickr.destroy();
            const disableFn = el.classList.contains('datepicker-no-disable')
                ? []
                : [function(date) {
                    const day = date.getDay();
                    const dateStr = flatpickr.formatDate(date, 'Y-m-d');
                    const workDays = getWorkDays();
                    return !workDays.includes(day) || holidays.some(h => h.date === dateStr);
                }];
            flatpickr(el, {
                locale: 'ar',
                dateFormat: 'Y-m-d',
                disable: disableFn,
                onDayCreate: hijriEnabled ? function(dObj, dStr, fp, dayElem) {
                    try {
                        const day = new Intl.DateTimeFormat('en-u-ca-islamic', { day: 'numeric' })
                            .format(dayElem.dateObj);
                        const span = document.createElement('span');
                        span.style.cssText = 'display:block;font-size:10px;color:#888;';
                        span.textContent = day;
                        dayElem.appendChild(span);
                    } catch {}
                } : null
            });
        });
    }

    function reinitAllFlatpickr() {
        document.querySelectorAll('.datepicker, .datepicker-no-disable, .vacation-date').forEach(el => {
            if (el._flatpickr) el._flatpickr.destroy();
        });
        initFlatpickr('.datepicker');
        initFlatpickr('.datepicker-no-disable');
        document.querySelectorAll('.vacation-date').forEach(el => initFlatpickr(el));
    }

    // ====================== عناصر DOM ======================
    const loginSection = document.getElementById('login-section');
    const appContent = document.getElementById('app-content');
    const adminUserForm = document.getElementById('admin-user-form');

    // ====================== التنقل ======================
    function openSidebar() {
        document.getElementById('sidebar').classList.add('open');
        document.getElementById('sidebar-overlay').classList.add('show');
        document.body.style.overflow = 'hidden';
    }

    function closeSidebar() {
        document.getElementById('sidebar').classList.remove('open');
        document.getElementById('sidebar-overlay').classList.remove('show');
        document.body.style.overflow = '';
    }

    function navigateTo(sectionName, skipSave = false) {
        currentSection = sectionName;

        document.querySelectorAll('#app-content .app-section').forEach(sec => {
            sec.classList.toggle('active', sec.dataset.section === sectionName);
        });

        document.querySelectorAll('.nav-item[data-section]').forEach(item => {
            item.classList.toggle('active', item.dataset.section === sectionName);
        });

        if (sectionName === 'reports') {
            setTimeout(() => { if (typeof updateCharts === 'function') updateCharts(); }, 80);
        }
        if (sectionName === 'admin-dashboard') {
            setTimeout(() => renderAdminSummary(), 50);
        }
        if (sectionName === 'admin-reports') {
            setTimeout(() => {
                renderAdminSummary();
                renderAuditLog();
            }, 50);
        }

        window.scrollTo({ top: 0, behavior: 'smooth' });
        closeSidebar();

        if (!skipSave) saveNavState();
    }

    function initNavigation() {
        document.getElementById('menu-toggle').addEventListener('click', openSidebar);
        document.getElementById('sidebar-close').addEventListener('click', closeSidebar);
        document.getElementById('sidebar-overlay').addEventListener('click', closeSidebar);

        document.querySelectorAll('.nav-item[data-section]').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                navigateTo(item.dataset.section);
            });
        });

        const sLogout = document.getElementById('sidebar-logout');
        if (sLogout) sLogout.addEventListener('click', (e) => {
            e.preventDefault();
            logout();
            closeSidebar();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeSidebar();
        });
    }

    // ====================== التبويبات الفرعية ======================
    function initSubTabs() {
        document.querySelectorAll('.app-section').forEach(section => {
            const tabs = section.querySelectorAll('.sub-tab');
            const contents = section.querySelectorAll('.sub-tab-content');
            if (tabs.length === 0) return;

            tabs.forEach(tab => {
                tab.addEventListener('click', () => {
                    const targetTab = tab.dataset.tab;
                    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === targetTab));
                    contents.forEach(c => c.classList.toggle('active', c.dataset.tab === targetTab));
                    saveNavState();
                });
            });
        });
    }

    function goToSubTab(sectionName, tabName, skipSave = false) {
        const section = document.querySelector(`.app-section[data-section="${sectionName}"]`);
        if (!section) return;

        const tabs = section.querySelectorAll('.sub-tab');
        const contents = section.querySelectorAll('.sub-tab-content');

        tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
        contents.forEach(c => c.classList.toggle('active', c.dataset.tab === tabName));

        if (!skipSave) saveNavState();
    }

    // ====================== حفظ/استرجاع التنقل ======================
    const NAV_STATE_KEY = 'vacationApp_navState';

    function saveNavState() {
        if (!currentUser) return;
        const subTabs = {};
        document.querySelectorAll('.app-section').forEach(sec => {
            const activeTab = sec.querySelector('.sub-tab.active');
            if (activeTab) subTabs[sec.dataset.section] = activeTab.dataset.tab;
        });
        const state = { currentSection, subTabs, user: currentUser, timestamp: Date.now() };
        try { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(state)); } catch {}
    }

    function loadNavState() {
        try { return JSON.parse(localStorage.getItem(NAV_STATE_KEY)) || null; }
        catch { return null; }
    }

    function restoreNavState() {
        const state = loadNavState();
        if (!state || !state.currentSection) return false;
        if (state.user && state.user !== currentUser) return false;

        const section = document.querySelector(`.app-section[data-section="${state.currentSection}"]`);
        if (!section) return false;
        if (section.classList.contains('admin-only') && !isAdmin) return false;

        if (state.subTabs) {
            for (const [sec, tab] of Object.entries(state.subTabs)) {
                goToSubTab(sec, tab, true);
            }
        }

        navigateTo(state.currentSection, true);

        setTimeout(() => {
            showToast(t('restored_location'), 'info', 2500);
        }, 400);

        return true;
    }

    function clearNavState() {
        try { localStorage.removeItem(NAV_STATE_KEY); } catch {}
    }

    // ====================== الاختصارات المخصصة ======================
    function normalizeShortcut(keys) {
        if (!Array.isArray(keys)) return '';
        return keys.map(k => k.trim()).sort().join('+').toLowerCase();
    }

    function keysMatchEvent(event, keys) {
        if (!Array.isArray(keys) || keys.length === 0) return false;
        const target = keys.map(k => k.toLowerCase()).sort();
        const actual = [];
        if (event.ctrlKey) actual.push('ctrl');
        if (event.altKey) actual.push('alt');
        if (event.shiftKey) actual.push('shift');
        if (event.metaKey) actual.push('meta');

        let mainKey = event.key || '';
        if (['Control', 'Alt', 'Shift', 'Meta'].includes(mainKey)) return false;
        if (mainKey === ' ') mainKey = 'Space';
        if (mainKey.length === 1) mainKey = mainKey.toLowerCase();
        actual.push(mainKey.toLowerCase());

        if (actual.length !== target.length) return false;
        return actual.sort().every((k, i) => k === target[i]);
    }

    function findConflict(actionName, keys) {
        const normalized = normalizeShortcut(keys);
        for (const [name, config] of Object.entries(customShortcuts)) {
            if (name === actionName) continue;
            if (normalizeShortcut(config.keys) === normalized) return name;
        }
        return null;
    }

    async function loadCustomShortcuts() {
        const stored = await storage.getItem('customShortcuts');
        if (stored && typeof stored === 'object') {
            customShortcuts = stored;
        } else {
            customShortcuts = JSON.parse(JSON.stringify(DEFAULT_SHORTCUTS));
        }
        for (const key in DEFAULT_SHORTCUTS) {
            if (!customShortcuts[key]) customShortcuts[key] = { ...DEFAULT_SHORTCUTS[key] };
        }
    }

    async function saveCustomShortcuts() {
        await storage.setItem('customShortcuts', customShortcuts);
    }

    function renderShortcutsEditor() {
        const container = document.getElementById('shortcuts-editor');
        if (!container) return;
        container.innerHTML = '';

        const order = ['help', 'sidebar', 'save', 'logout', 'prevSection', 'nextSection', 'prevTab', 'nextTab'];

        order.forEach(actionName => {
            const config = customShortcuts[actionName];
            if (!config) return;

            const conflictAction = findConflict(actionName, config.keys);
            const row = document.createElement('div');
            row.className = 'shortcut-row' + (conflictAction ? ' conflict' : '');

            const labelText = currentLang === 'ar' ? config.label_ar : config.label_en;
            const keysHTML = config.keys.map(k => `<span class="key-cap">${k}</span>`).join('');

            row.innerHTML = `
                <div class="shortcut-label">
                    <span class="shortcut-label-icon">${config.icon}</span>
                    <span>${labelText}</span>
                    ${conflictAction ? `<span class="shortcut-conflict-badge">⚠️</span>` : ''}
                </div>
                <div class="shortcut-keys" data-action="${actionName}" title="${t('shortcut_edit_hint')}">
                    ${keysHTML}
                </div>
                <div class="shortcut-row-actions">
                    <button class="shortcut-reset-single" data-action="${actionName}" title="${t('reset_shortcuts')}">↺</button>
                </div>
            `;
            container.appendChild(row);
        });

        container.querySelectorAll('.shortcut-keys').forEach(el => {
            el.addEventListener('click', () => openShortcutRecorder(el.dataset.action));
        });

        container.querySelectorAll('.shortcut-reset-single').forEach(btn => {
            btn.addEventListener('click', async () => {
                customShortcuts[btn.dataset.action] = JSON.parse(JSON.stringify(DEFAULT_SHORTCUTS[btn.dataset.action]));
                await saveCustomShortcuts();
                renderShortcutsEditor();
                showToast(t('shortcut_saved'), 'success');
            });
        });
    }

    function openShortcutRecorder(actionName) {
        const config = customShortcuts[actionName];
        if (!config) return;
        const labelText = currentLang === 'ar' ? config.label_ar : config.label_en;

        let recordedKeys = [];

        showModal({
            title: currentLang === 'ar' ? `تسجيل اختصار: ${labelText}` : `Record shortcut: ${labelText}`,
            message: `
                <div class="recording-indicator">${t('recording_shortcut')}</div>
                <div class="recorded-keys" id="recorder-display">
                    <span class="placeholder">${t('press_keys')}</span>
                </div>
                <p style="font-size:12px;color:var(--dark);text-align:center;">
                    ${t('shortcut_edit_hint')}
                </p>
            `,
            icon: '⌨️',
            showCancel: true,
            okText: t('ok'),
            cancelText: t('cancel'),
            onRender: (overlay, close) => {
                const display = overlay.querySelector('#recorder-display');

                const updateDisplay = () => {
                    if (recordedKeys.length === 0) {
                        display.innerHTML = `<span class="placeholder">${t('press_keys')}</span>`;
                    } else {
                        display.innerHTML = recordedKeys.map(k => `<kbd>${k}</kbd>`).join('');
                    }
                };

                const keydownHandler = (e) => {
                    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
                        const preview = [];
                        if (e.ctrlKey) preview.push('Ctrl');
                        if (e.altKey) preview.push('Alt');
                        if (e.shiftKey) preview.push('Shift');
                        if (e.metaKey) preview.push('Meta');
                        if (preview.length > 0) {
                            recordedKeys = preview;
                            updateDisplay();
                        }
                        return;
                    }

                    e.preventDefault();
                    e.stopPropagation();

                    const keys = [];
                    if (e.ctrlKey) keys.push('Ctrl');
                    if (e.altKey) keys.push('Alt');
                    if (e.shiftKey) keys.push('Shift');
                    if (e.metaKey) keys.push('Meta');

                    let mainKey = e.key;
                    if (mainKey === ' ') mainKey = 'Space';
                    if (mainKey.length === 1) mainKey = mainKey.toUpperCase();
                    keys.push(mainKey);

                    recordedKeys = keys;
                    updateDisplay();
                };

                overlay.addEventListener('keydown', keydownHandler);

                overlay.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') {
                        e.stopPropagation();
                        e.preventDefault();
                        close(null);
                    }
                });

                const okBtn = overlay.querySelector('.modal-ok');
                okBtn.addEventListener('click', async () => {
                    if (recordedKeys.length === 0) return;
                    const conflict = findConflict(actionName, recordedKeys);
                    if (conflict) {
                        const conflictLabel = currentLang === 'ar'
                            ? customShortcuts[conflict].label_ar
                            : customShortcuts[conflict].label_en;
                        showToast(`${t('shortcut_conflict')}: ${conflictLabel}`, 'error');
                        return;
                    }
                    customShortcuts[actionName].keys = [...recordedKeys];
                    await saveCustomShortcuts();
                    renderShortcutsEditor();
                    showToast(t('shortcut_saved'), 'success');
                    close(true);
                });
            }
        });
    }

    function initKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            const tag = (e.target.tagName || '').toLowerCase();
            const isField = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

            // Ctrl + / : المساعدة
            if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === '/') {
                e.preventDefault();
                showKeyboardShortcutsHelp();
                return;
            }

            if (isField) return;

            // Alt + رقم
            if (e.altKey && !e.ctrlKey && !e.shiftKey) {
                const num = parseInt(e.key, 10);
                if (!isNaN(num) && num >= 0 && num <= 9) {
                    e.preventDefault();
                    navigateToSectionByIndex(num);
                    return;
                }
            }

            // Alt + Shift + رقم
            if (e.altKey && e.shiftKey && !e.ctrlKey) {
                const num = parseInt(e.key, 10);
                if (!isNaN(num) && num >= 0 && num <= 9) {
                    e.preventDefault();
                    navigateSubTabByIndex(num);
                    return;
                }
            }

            // الاختصارات المخصصة
            for (const [actionName, config] of Object.entries(customShortcuts)) {
                if (keysMatchEvent(e, config.keys)) {
                    e.preventDefault();
                    runShortcutAction(actionName);
                    return;
                }
            }
        });

        const helpBtn = document.getElementById('keyboard-help-btn');
        if (helpBtn) helpBtn.addEventListener('click', showKeyboardShortcutsHelp);
    }

    function runShortcutAction(actionName) {
        switch (actionName) {
            case 'help': showKeyboardShortcutsHelp(); break;
            case 'sidebar': {
                const sb = document.getElementById('sidebar');
                if (sb.classList.contains('open')) closeSidebar();
                else openSidebar();
                break;
            }
            case 'save':
                saveData().then(() => showToast(t('saved'), 'success'));
                break;
            case 'logout':
                if (currentUser) logout();
                break;
            case 'prevSection': navigateSectionByOffset(-1); break;
            case 'nextSection': navigateSectionByOffset(1); break;
            case 'prevTab': navigateSubTabByOffset(-1); break;
            case 'nextTab': navigateSubTabByOffset(1); break;
        }
    }

    function getVisibleNavItems() {
        return Array.from(document.querySelectorAll('.nav-item[data-section]')).filter(item => {
            const group = item.closest('.nav-group');
            if (group && group.classList.contains('admin-only') && !isAdmin) return false;
            return true;
        });
    }

    function getSectionDisplayName(sectionName) {
        const item = document.querySelector(`.nav-item[data-section="${sectionName}"]`);
        if (!item) return sectionName;
        const textSpan = item.querySelector('span[data-i18n]');
        return textSpan ? textSpan.textContent : sectionName;
    }

    function getSectionIcon(sectionName) {
        const item = document.querySelector(`.nav-item[data-section="${sectionName}"]`);
        if (!item) return '📄';
        const iconSpan = item.querySelector('.nav-icon');
        return iconSpan ? iconSpan.textContent : '📄';
    }

    function navigateToSectionByIndex(num) {
        const visibleItems = getVisibleNavItems();
        const idx = (num === 0) ? 9 : num - 1;
        if (idx < 0 || idx >= visibleItems.length) return;

        const targetSection = visibleItems[idx].dataset.section;
        if (!targetSection) return;

        navigateTo(targetSection);

        const icon = getSectionIcon(targetSection);
        const name = getSectionDisplayName(targetSection);
        showNavHud(icon, name, `Alt + ${num}`);

        const targetSectionEl = document.querySelector(`.app-section[data-section="${targetSection}"]`);
        if (targetSectionEl) {
            targetSectionEl.classList.add('flash-nav');
            setTimeout(() => targetSectionEl.classList.remove('flash-nav'), 700);
        }
    }

    function navigateSubTabByIndex(num) {
        const activeSection = document.querySelector('.app-section.active');
        if (!activeSection) return;

        const tabs = activeSection.querySelectorAll('.sub-tab');
        const idx = (num === 0) ? 9 : num - 1;
        if (idx < 0 || idx >= tabs.length) return;

        tabs[idx].click();
        const tabText = tabs[idx].querySelector('span[data-i18n]');
        showNavHud('📑', tabText ? tabText.textContent : '', `Alt + Shift + ${num}`);
    }

    function navigateSubTabByOffset(offset) {
        const activeSection = document.querySelector('.app-section.active');
        if (!activeSection) return;

        const tabs = Array.from(activeSection.querySelectorAll('.sub-tab'));
        if (tabs.length === 0) return;

        const currentIdx = tabs.findIndex(t => t.classList.contains('active'));
        const newIdx = (currentIdx + offset + tabs.length) % tabs.length;
        tabs[newIdx].click();

        const tabText = tabs[newIdx].querySelector('span[data-i18n]');
        showNavHud('📑', tabText ? tabText.textContent : '', offset > 0 ? 'Alt + →' : 'Alt + ←');
    }

    function navigateSectionByOffset(offset) {
        const visibleItems = getVisibleNavItems();
        if (visibleItems.length === 0) return;

        const currentIdx = visibleItems.findIndex(i => i.dataset.section === currentSection);
        const newIdx = (currentIdx + offset + visibleItems.length) % visibleItems.length;
        const target = visibleItems[newIdx].dataset.section;
        navigateTo(target);

        const icon = getSectionIcon(target);
        const name = getSectionDisplayName(target);
        showNavHud(icon, name, offset > 0 ? 'Alt + ↓' : 'Alt + ↑');
    }

    function showKeyboardShortcutsHelp() {
        const isAr = currentLang === 'ar';
        const rows = [];

        const visibleItems = getVisibleNavItems();
        visibleItems.slice(0, 10).forEach((item, i) => {
            const name = item.querySelector('span[data-i18n]')?.textContent || item.dataset.section;
            rows.push([`<kbd>Alt</kbd> + <kbd>${i + 1}</kbd>`, name]);
        });

        Object.values(customShortcuts).forEach(config => {
            const labelText = isAr ? config.label_ar : config.label_en;
            const keysHTML = config.keys.map(k => `<kbd>${k}</kbd>`).join(' + ');
            rows.push([keysHTML, labelText]);
        });

        rows.push([`<kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>1</kbd>..<kbd>9</kbd>`, isAr ? 'التبويبات الفرعية' : 'Sub-tabs']);
        rows.push([`<kbd>Esc</kbd>`, isAr ? 'إغلاق القوائم والنوافذ' : 'Close menus and dialogs']);
        rows.push([`<kbd>Enter</kbd>`, isAr ? 'تأكيد في النوافذ المنبثقة' : 'Confirm in dialogs']);

        const tableHTML = `
            <table class="shortcuts-table">
                <thead><tr>
                    <th>${t('shortcut_col')}</th>
                    <th>${t('action_col')}</th>
                </tr></thead>
                <tbody>
                    ${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}
                </tbody>
            </table>
            <div class="shortcut-hint">
                <span>💡</span>
                <span>${isAr
                    ? 'يمكنك تخصيص الاختصارات من الإعدادات → تخصيص اختصارات لوحة المفاتيح.'
                    : 'Customize shortcuts from Settings → Customize Keyboard Shortcuts.'}</span>
            </div>
        `;

        showModal({
            title: t('keyboard_shortcuts'),
            message: tableHTML,
            icon: '',
            okText: t('ok')
        });
    }

    // ============================================================
    //                    إدارة الجلسة (Session)
    // ============================================================

    function initSession() {
        sessionTimeoutEnabled = localStorage.getItem('sessionTimeoutEnabled') === '1';
        sessionDurationMinutes = parseInt(localStorage.getItem('sessionDuration') || '30', 10);
        sessionWarningMinutes = parseInt(localStorage.getItem('sessionWarning') || '2', 10);

        const toggle = document.getElementById('session-timeout-toggle');
        const durInput = document.getElementById('session-duration');
        const warnInput = document.getElementById('session-warning');
        if (toggle) toggle.checked = sessionTimeoutEnabled;
        if (durInput) durInput.value = sessionDurationMinutes;
        if (warnInput) warnInput.value = sessionWarningMinutes;

        if (toggle) toggle.addEventListener('change', (e) => {
            sessionTimeoutEnabled = e.target.checked;
            localStorage.setItem('sessionTimeoutEnabled', sessionTimeoutEnabled ? '1' : '0');
            logAction('change_setting', `انتهاء الجلسة: ${sessionTimeoutEnabled}`);
            if (sessionTimeoutEnabled && currentUser) startSessionMonitoring();
            else stopSessionMonitoring();
        });

        if (durInput) durInput.addEventListener('change', (e) => {
            const v = Math.max(1, Math.min(480, parseInt(e.target.value, 10) || 30));
            sessionDurationMinutes = v;
            durInput.value = v;
            localStorage.setItem('sessionDuration', String(v));
            if (sessionTimeoutEnabled && currentUser) resetSessionTimer();
        });

        if (warnInput) warnInput.addEventListener('change', (e) => {
            const v = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 2));
            sessionWarningMinutes = v;
            warnInput.value = v;
            localStorage.setItem('sessionWarning', String(v));
        });

        ACTIVITY_EVENTS.forEach(ev => {
            document.addEventListener(ev, throttledActivity, { passive: true });
        });

        if (sessionTimeoutEnabled && currentUser) startSessionMonitoring();
    }

    function throttledActivity() {
        const now = Date.now();
        if (now - lastActivityThrottle < 5000) return;
        lastActivityThrottle = now;
        lastActivityTime = now;
        sessionWarningShown = false;
        if (sessionTimeoutEnabled && currentUser) resetSessionTimer();
    }

    function startSessionMonitoring() {
        stopSessionMonitoring();
        lastActivityTime = Date.now();
        sessionWarningShown = false;
        resetSessionTimer();
        updateSessionCountdown();
    }

    function stopSessionMonitoring() {
        if (sessionTimer) clearTimeout(sessionTimer);
        if (sessionWarningTimer) clearTimeout(sessionWarningTimer);
        if (sessionCountdownInterval) clearInterval(sessionCountdownInterval);
        sessionTimer = null;
        sessionWarningTimer = null;
        sessionCountdownInterval = null;
        const cd = document.getElementById('session-countdown');
        if (cd) cd.classList.remove('show');
    }

    function resetSessionTimer() {
        if (!sessionTimeoutEnabled || !currentUser) return;
        if (sessionTimer) clearTimeout(sessionTimer);
        if (sessionWarningTimer) clearTimeout(sessionWarningTimer);

        const durationMs = sessionDurationMinutes * 60 * 1000;
        const warningMs = Math.max(0, durationMs - sessionWarningMinutes * 60 * 1000);

        sessionWarningTimer = setTimeout(() => {
            if (!sessionWarningShown && sessionTimeoutEnabled && currentUser) {
                sessionWarningShown = true;
                showSessionWarning();
            }
        }, warningMs);

        sessionTimer = setTimeout(() => {
            if (sessionTimeoutEnabled && currentUser) {
                endSession('timeout');
            }
        }, durationMs);
    }

    function updateSessionCountdown() {
        if (sessionCountdownInterval) clearInterval(sessionCountdownInterval);
        if (!sessionTimeoutEnabled || !currentUser) return;

        const cd = document.getElementById('session-countdown');
        if (!cd) return;
        cd.classList.add('show');

        const tick = () => {
            const elapsed = Date.now() - lastActivityTime;
            const remaining = sessionDurationMinutes * 60 * 1000 - elapsed;
            if (remaining <= 0) {
                cd.querySelector('.session-countdown-text').textContent = '00:00';
                return;
            }
            const min = Math.floor(remaining / 60000);
            const sec = Math.floor((remaining % 60000) / 1000);
            const text = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
            cd.querySelector('.session-countdown-text').textContent = text;

            cd.classList.remove('warning', 'critical');
            if (remaining <= sessionWarningMinutes * 60 * 1000) {
                cd.classList.add('critical');
            } else if (remaining <= sessionWarningMinutes * 60 * 1000 * 2) {
                cd.classList.add('warning');
            }
        };
        tick();
        sessionCountdownInterval = setInterval(tick, 1000);
    }

    function showSessionWarning() {
        if (!sessionTimeoutEnabled || !currentUser) return;
        const remainingSec = sessionWarningMinutes * 60;

        showModal({
            title: t('session_warning_title'),
            message: `
                <div class="session-warning-box">
                    <p>${t('session_warning_msg')}</p>
                    <div class="session-timer-display" id="session-warn-timer">${remainingSec}</div>
                    <p>${t('seconds')}</p>
                </div>
            `,
            icon: '⏱️',
            showCancel: false,
            okText: t('extend_session'),
            okClass: 'btn-success',
            closeOnOk: true,
            onRender: (overlay, close) => {
                let count = remainingSec;
                const display = overlay.querySelector('#session-warn-timer');
                const interval = setInterval(() => {
                    count--;
                    if (display) display.textContent = count;
                    if (count <= 0) clearInterval(interval);
                }, 1000);
                overlay.querySelector('.modal-ok').addEventListener('click', () => {
                    clearInterval(interval);
                });
            }
        }).then((result) => {
            if (result === true) {
                lastActivityTime = Date.now();
                sessionWarningShown = false;
                resetSessionTimer();
                showToast(t('session_extended'), 'success');
            }
        });
    }

    function endSession(reason = 'timeout') {
        logAction('logout', `انتهاء الجلسة (${reason})`);
        showToast(t('session_expired'), 'warning', 6000);

        currentUser = null;
        isAdmin = false;
        knownUnreadNotificationIds.clear();
        sessionStorage.removeItem('loggedUser');
        document.body.classList.remove('is-admin');
        clearNavState();
        stopSessionMonitoring();
        loginSection.style.display = 'block';
        appContent.style.display = 'none';
        document.querySelectorAll('#app-content .app-section').forEach(s => s.classList.remove('active'));
    }

    // ============================================================
    //               النسخ الاحتياطي التلقائي (Auto Backup)
    // ============================================================

    function initAutoBackup() {
        autoBackupEnabled = localStorage.getItem('autoBackupEnabled') === '1';
        backupFrequency = localStorage.getItem('backupFrequency') || 'daily';

        const toggle = document.getElementById('auto-backup-toggle');
        const freq = document.getElementById('backup-frequency');
        if (toggle) toggle.checked = autoBackupEnabled;
        if (freq) freq.value = backupFrequency;

        if (toggle) toggle.addEventListener('change', (e) => {
            autoBackupEnabled = e.target.checked;
            localStorage.setItem('autoBackupEnabled', autoBackupEnabled ? '1' : '0');
            logAction('change_setting', `النسخ التلقائي: ${autoBackupEnabled}`);
            if (autoBackupEnabled) {
                scheduleAutoBackup();
                showToast(t('auto_backup_enabled'), 'success');
            } else {
                stopAutoBackup();
                showToast(t('auto_backup_disabled'), 'info');
            }
            updateBackupStatus();
        });

        if (freq) freq.addEventListener('change', (e) => {
            backupFrequency = e.target.value;
            localStorage.setItem('backupFrequency', backupFrequency);
            if (autoBackupEnabled) scheduleAutoBackup();
            updateBackupStatus();
        });

        const runNow = document.getElementById('run-backup-now');
        if (runNow) runNow.addEventListener('click', async () => {
            await createBackup('manual');
            showToast(t('backup_created'), 'success');
        });

        const viewBtn = document.getElementById('view-backups-btn');
        if (viewBtn) viewBtn.addEventListener('click', showBackupsList);

        const dl = document.getElementById('download-latest-backup');
        if (dl) dl.addEventListener('click', downloadLatestBackup);

        if (autoBackupEnabled && currentUser) {
            scheduleAutoBackup();
            checkAndRunDueBackup();
        }

        updateBackupStatus();
    }

    function getBackupIntervalMs() {
        switch (backupFrequency) {
            case 'hourly': return 60 * 60 * 1000;
            case 'weekly': return 7 * 24 * 60 * 60 * 1000;
            case 'daily':
            default:       return 24 * 60 * 60 * 1000;
        }
    }

    function scheduleAutoBackup() {
        stopAutoBackup();
        if (!autoBackupEnabled) return;
        const intervalMs = getBackupIntervalMs();
        autoBackupTimer = setInterval(async () => {
            if (autoBackupEnabled) await createBackup('auto');
        }, intervalMs);
    }

    function stopAutoBackup() {
        if (autoBackupTimer) {
            clearInterval(autoBackupTimer);
            autoBackupTimer = null;
        }
    }

    async function checkAndRunDueBackup() {
        if (!autoBackupEnabled) return;
        const lastRun = parseInt(localStorage.getItem('lastAutoBackupTime') || '0', 10);
        const now = Date.now();
        if (now - lastRun >= getBackupIntervalMs()) {
            setTimeout(async () => {
                await createBackup('auto');
            }, 5000);
        }
    }

    async function createBackup(type = 'manual') {
        try {
            const backup = {
                id: generateId(),
                type,
                timestamp: new Date().toISOString(),
                createdBy: currentUser || 'system',
                version: 'v5',
                data: {
                    users: JSON.parse(JSON.stringify(users)),
                    vacations: JSON.parse(JSON.stringify(vacations)),
                    requests: JSON.parse(JSON.stringify(requests)),
                    notifications: JSON.parse(JSON.stringify(notifications)),
                    permissions: JSON.parse(JSON.stringify(permissions)),
                    holidays: JSON.parse(JSON.stringify(holidays)),
                    auditLog: auditLog.slice(-200)
                }
            };

            const backups = await getBackups();
            backups.push(backup);
            const sorted = backups.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
            const trimmed = sorted.slice(0, MAX_AUTO_BACKUPS);

            await storage.setItem('backups', trimmed);

            if (type === 'auto') {
                localStorage.setItem('lastAutoBackupTime', String(Date.now()));
            }

            logAction('export_data', `نسخة احتياطية ${type === 'auto' ? 'تلقائية' : 'يدوية'}`);
            updateBackupStatus();
            return backup;
        } catch (err) {
            console.error('Backup failed:', err);
            showToast(t('backup_failed'), 'error');
            return null;
        }
    }

    async function getBackups() {
        const backups = await storage.getItem('backups');
        return Array.isArray(backups) ? backups : [];
    }

    async function updateBackupStatus() {
        const info = document.getElementById('backup-status-info');
        if (!info) return;
        const backups = await getBackups();
        const autoBackups = backups.filter(b => b.type === 'auto');
        const lastAuto = autoBackups.length > 0
            ? autoBackups.sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0]
            : null;

        const freqLabel = {
            hourly: t('freq_hourly'),
            daily:  t('freq_daily'),
            weekly: t('freq_weekly')
        }[backupFrequency];

        const lastTime = lastAuto
            ? new Date(lastAuto.timestamp).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US')
            : t('backup_none');

        info.innerHTML = `
            <div class="backup-row">
                <strong>${t('backup_status')}:</strong>
                <span>${autoBackupEnabled
                    ? `${t('backup_enabled')} — ${freqLabel}`
                    : t('backup_disabled_state')}</span>
            </div>
            <div class="backup-row">
                <strong>${t('backup_last_auto')}:</strong>
                <span>${lastTime}</span>
            </div>
            <div class="backup-row">
                <strong>${t('backup_saved_count')}:</strong>
                <span class="backup-count">${backups.length}</span>
            </div>
        `;
    }

    async function showBackupsList() {
        const backups = await getBackups();
        if (backups.length === 0) {
            return await showAlert(t('no_backups'), t('backups_title'), '📭');
        }

        const sorted = backups.slice().sort((a, b) => b.timestamp.localeCompare(a.timestamp));

        const listHTML = `
            <div class="backup-list">
                ${sorted.map(b => {
                    const isAuto = b.type === 'auto';
                    const dateStr = new Date(b.timestamp).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US');
                    const stats = {
                        users: Object.keys(b.data.users || {}).length,
                        vacations: (b.data.vacations || []).length
                    };
                    return `
                        <div class="backup-item">
                            <div class="backup-item-info">
                                <div class="backup-item-title">
                                    ${dateStr}
                                    <span class="backup-type-badge ${isAuto ? 'backup-type-auto' : 'backup-type-manual'}">
                                        ${isAuto ? t('backup_auto_label') : t('backup_manual_label')}
                                    </span>
                                </div>
                                <div class="backup-item-subtitle">
                                    ${t('users_label')}: ${stats.users} ·
                                    ${t('leaves_label')}: ${stats.vacations}
                                </div>
                            </div>
                            <div class="backup-item-actions">
                                <button class="btn btn-primary btn-sm" data-restore="${b.id}">↺</button>
                                <button class="btn btn-secondary btn-sm" data-download="${b.id}">⬇️</button>
                                <button class="btn btn-danger btn-sm" data-delete="${b.id}">🗑️</button>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;

        await showModal({
            title: t('backups_title'),
            message: listHTML,
            icon: '',
            okText: t('ok'),
            onRender: (overlay, close) => {
                overlay.querySelectorAll('[data-restore]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const id = btn.dataset.restore;
                        const backup = backups.find(b => b.id === id);
                        if (!backup) return;
                        const ok = await showConfirm(t('restore_confirm'), t('confirm'), '⚠️');
                        if (!ok) return;

                        pushState();
                        users = backup.data.users || {};
                        vacations = backup.data.vacations || [];
                        requests = backup.data.requests || [];
                        notifications = backup.data.notifications || [];
                        permissions = backup.data.permissions || [];
                        holidays = backup.data.holidays || [];
                        auditLog = backup.data.auditLog || [];

                        logAction('import_data', `استرجاع نسخة ${backup.id}`);
                        await saveData();
                        showToast(t('restored_success'), 'success');
                        close(true);
                        refreshUI();
                    });
                });

                overlay.querySelectorAll('[data-download]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const id = btn.dataset.download;
                        const backup = backups.find(b => b.id === id);
                        if (!backup) return;
                        downloadBackupAsFile(backup);
                    });
                });

                overlay.querySelectorAll('[data-delete]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const id = btn.dataset.delete;
                        const ok = await showConfirm(t('backup_deleted'), t('delete'), '⚠️');
                        if (!ok) return;
                        const filtered = backups.filter(b => b.id !== id);
                        await storage.setItem('backups', filtered);
                        updateBackupStatus();
                        close(true);
                        showToast(t('deleted'), 'success');
                    });
                });
            }
        });
    }

    function downloadBackupAsFile(backup) {
        const content = {
            ...backup.data,
            _meta: {
                timestamp: backup.timestamp,
                type: backup.type,
                version: backup.version
            }
        };
        const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        const date = new Date(backup.timestamp);
        const stamp = `${date.getFullYear()}${String(date.getMonth()+1).padStart(2,'0')}${String(date.getDate()).padStart(2,'0')}_${String(date.getHours()).padStart(2,'0')}${String(date.getMinutes()).padStart(2,'0')}`;
        a.download = `backup_${backup.type}_${stamp}.json`;
        a.click();
    }

    async function downloadLatestBackup() {
        const backups = await getBackups();
        if (backups.length === 0) {
            return await showAlert(t('no_backups'), t('alert'), '📭');
        }
        const latest = backups.sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
        downloadBackupAsFile(latest);
        showToast(t('latest_downloaded'), 'success');
    }

    // ====================== واجهة المستخدم ======================
    function addDateField(value = '') {
        const container = document.getElementById('vacation-dates-container');
        const div = document.createElement('div');
        div.className = 'date-range';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'vacation-date datepicker';
        input.value = value;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-danger btn-sm';
        btn.textContent = '×';
        btn.addEventListener('click', () => div.remove());
        div.appendChild(input);
        div.appendChild(btn);
        container.appendChild(div);
        initFlatpickr(input);
    }

    function addMissionDateField(value = '') {
        const container = document.getElementById('mission-dates-container');
        const div = document.createElement('div');
        div.className = 'date-range';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'mission-date datepicker';
        input.placeholder = t('permission_date');
        input.value = value;
        const removeButton = document.createElement('button');
        removeButton.type = 'button';
        removeButton.className = 'btn btn-danger btn-sm';
        removeButton.textContent = '×';
        removeButton.addEventListener('click', () => div.remove());
        div.append(input, removeButton);
        container.appendChild(div);
        initFlatpickr(input);
    }

    function updatePermissionFormMode() {
        const isMission = document.getElementById('permission-kind').value === 'mission';
        document.getElementById('regular-permission-fields').hidden = isMission;
        document.getElementById('mission-fields').hidden = !isMission;
        document.getElementById('permission-session').required = !isMission;
        document.getElementById('permission-date').required = !isMission;
    }

    async function addMissionDateRange() {
        const start = document.getElementById('mission-range-start').value;
        const end = document.getElementById('mission-range-end').value;
        if (!start || !end) return await showAlert(t('select_dates'), t('alert'), '⚠️');
        if (end < start) return await showAlert(t('end_before_start'), t('error'), '❌');

        const [startYear, startMonth, startDay] = start.split('-').map(Number);
        const [endYear, endMonth, endDay] = end.split('-').map(Number);
        const current = new Date(startYear, startMonth - 1, startDay, 12);
        const last = new Date(endYear, endMonth - 1, endDay, 12);
        const dates = [];
        while (current <= last) {
            const date = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
            if (isWorkingDay(date)) dates.push(date);
            current.setDate(current.getDate() + 1);
        }
        if (dates.length === 0) return await showAlert(t('no_working_dates'), t('alert'), '⚠️');

        dates.forEach(date => addMissionDateField(date));
        document.getElementById('mission-range-start').value = '';
        document.getElementById('mission-range-end').value = '';
    }

    async function refreshUI() {
        if (!currentUser) return;
        const u = users[currentUser];
        if (!u) return;

        updateUserGreeting(u.name || currentUser);

        const age = calculateAge(u.birthdate);
        const alloc = getAllocatedDays(u.birthdate);

        const elUser = document.getElementById('display-username');
        if (elUser) elUser.textContent = u.name;
        const elAge = document.getElementById('display-age');
        if (elAge) elAge.textContent = age;
        const elAlloc = document.getElementById('allocated-regular');
        if (elAlloc) elAlloc.textContent = alloc;

        const filtered = filterVacationsByYear(selectedFiscalYear);
        const userVac = filtered.filter(v => v.username === u.name);
        const usedRegular = userVac.filter(v => v.type === 'اعتيادية').length;
        const usedCasual = userVac.filter(v => v.type === 'عارضة').length;
        const usedSick = userVac.filter(v => v.type === 'مرضية').length;

        const elRem = document.getElementById('remaining-regular');
        if (elRem) elRem.textContent = Math.max(alloc - usedRegular, 0);
        const elCas = document.getElementById('remaining-casual');
        if (elCas) elCas.textContent = Math.max(CASUAL_DAYS - usedCasual, 0);
        const elSick = document.getElementById('remaining-sick');
        if (elSick) elSick.textContent = Math.max(SICK_DAYS - usedSick, 0);

        const remainingReg = alloc - usedRegular;
        if (remainingReg <= 5 && remainingReg > 0) {
            showNotification(t('low_balance', { days: remainingReg }));
        }

        const editBtn = document.getElementById('edit-user-btn');
        const deleteBtn = document.getElementById('delete-user-btn');
        if (editBtn) editBtn.disabled = isAdmin;
        if (deleteBtn) deleteBtn.disabled = isAdmin;

        populateFiscalYearFilter(document.getElementById('fiscal-year-filter'), selectedFiscalYear);
        populateFiscalYearFilter(document.getElementById('search-fiscal-year'), searchFiscalYear);
        populateVacationLogFilters();

        const pendingCount = requests.filter(r => r.status === 'pending').length;
        const badge = document.getElementById('pending-badge');
        if (badge) {
            badge.textContent = pendingCount;
            badge.style.display = pendingCount > 0 ? 'inline-block' : 'none';
        }
        const tabBadge = document.getElementById('pending-tab-badge');
        if (tabBadge) {
            tabBadge.textContent = pendingCount;
            tabBadge.classList.toggle('show', pendingCount > 0);
        }

        document.body.classList.toggle('is-admin', isAdmin);

        updateVacationTable();
        updateUserList();
        updateCharts();
        renderMyRequests();
        renderPendingRequests();
        renderNotifications();
        renderPermissions();
        renderHolidays();
        renderEmployeeHolidays();
        renderAuditLog();

        if (isAdmin) {
            renderAdminSummary();
            renderAdminEmployeeOverview();
        }
    }

    function renderAdminEmployeeOverview() {
        if (!isAdmin) return;
        const tbody = document.querySelector('#admin-employee-overview tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        Object.keys(users).filter(username => username !== ADMIN_USERNAME).sort().forEach(username => {
            const employee = users[username];
            const allocated = getAllocatedDays(employee.birthdate);
            const employeeVacations = vacations.filter(vacation => vacation.username === username);
            const usedRegular = employeeVacations.filter(vacation => vacation.type === 'اعتيادية').length;
            const usedCasual = employeeVacations.filter(vacation => vacation.type === 'عارضة').length;
            const usedSick = employeeVacations.filter(vacation => vacation.type === 'مرضية').length;
            const permissionCount = permissions.filter(permission =>
                permission.username === username && isPermissionApproved(permission)).length;
            const values = [
                employee.name || username,
                calculateAge(employee.birthdate),
                allocated,
                usedRegular,
                Math.max(allocated - usedRegular, 0),
                usedCasual,
                Math.max(CASUAL_DAYS - usedCasual, 0),
                usedSick,
                Math.max(SICK_DAYS - usedSick, 0),
                permissionCount
            ];
            const row = tbody.insertRow();
            values.forEach(value => { row.insertCell().textContent = String(value); });
        });
    }

    function updateUserGreeting(name = '') {
        const navbarName = document.getElementById('navbar-user-name');
        const sidebarGreeting = document.getElementById('sidebar-user-greeting');
        const hasName = Boolean(name);

        if (navbarName) {
            navbarName.textContent = hasName ? name : '';
            navbarName.hidden = !hasName;
        }
        if (sidebarGreeting) {
            sidebarGreeting.textContent = hasName
                ? `${currentLang === 'ar' ? 'مرحباً،' : 'Welcome,'} ${name}`
                : '';
            sidebarGreeting.hidden = !hasName;
        }
    }

    function updateVacationTable() {
        const tbody = document.querySelector('#vacation-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!currentUser) return;
        const employeeHeader = document.getElementById('vacation-employee-header');
        if (employeeHeader) employeeHeader.hidden = !isAdmin;
        const filtered = filterVacationsByYear(selectedFiscalYear)
            .filter(vacation => {
                if (!isAdmin) return vacation.username === currentUser;
                return (vacationEmployeeFilter === 'all' || vacation.username === vacationEmployeeFilter) &&
                    (!vacationSearchFilter || vacation.username.toLocaleLowerCase().includes(vacationSearchFilter.toLocaleLowerCase())) &&
                    (vacationTypeFilter === 'all' || vacation.type === vacationTypeFilter);
            });
        const toShow = filtered.slice(0, vacationDisplayLimit);

        toShow.forEach(vac => {
            const row = tbody.insertRow();
            if (isAdmin) row.insertCell().textContent = vac.username;
            const dateCell = hijriEnabled
                ? `${vac.date}<br><small style="color:var(--dark);">${toHijri(vac.date)}</small>`
                : vac.date;
            row.insertCell().innerHTML = dateCell;
            row.insertCell().textContent = vac.type;
            const deleteCell = row.insertCell();
            deleteCell.innerHTML = `<button class="btn btn-danger btn-sm delete-vacation"
                data-username="${vac.username}" data-date="${vac.date}" data-type="${vac.type}">X</button>`;
        });

        const loadMoreBtn = document.getElementById('load-more-vacations');
        const remaining = filtered.length - vacationDisplayLimit;
        if (remaining > 0) {
            loadMoreBtn.style.display = 'inline-block';
            loadMoreBtn.textContent = currentLang === 'ar'
                ? `تحميل المزيد (${remaining} متبقي)` : `Load More (${remaining} left)`;
        } else {
            loadMoreBtn.style.display = 'none';
        }

        document.querySelectorAll('.delete-vacation').forEach(btn => {
            btn.addEventListener('click', async () => {
                const date = btn.dataset.date, type = btn.dataset.type;
                const username = isAdmin ? btn.dataset.username : currentUser;
                const ok = await showConfirm(t('confirm_delete_vacation', { type, date }), t('delete'));
                if (!ok) return;
                pushState();
                vacations = vacations.filter(v =>
                    !(v.username === username && v.date === date && v.type === type));
                logAction('delete_vacation', `${username} - ${type} - ${date}`);
                await saveData();
                refreshUI();
            });
        });
    }

    function populateVacationLogFilters() {
        const employeeSelect = document.getElementById('vacation-employee-filter');
        if (!employeeSelect || !isAdmin) return;

        employeeSelect.innerHTML = '';
        const allOption = document.createElement('option');
        allOption.value = 'all';
        allOption.textContent = t('all_employees');
        employeeSelect.appendChild(allOption);

        const usernames = Object.keys(users).filter(username => username !== ADMIN_USERNAME);
        usernames.sort((a, b) => a.localeCompare(b)).forEach(username => {
            const option = document.createElement('option');
            option.value = username;
            option.textContent = username;
            employeeSelect.appendChild(option);
        });

        if (vacationEmployeeFilter !== 'all' && !usernames.includes(vacationEmployeeFilter)) {
            vacationEmployeeFilter = 'all';
        }
        employeeSelect.value = vacationEmployeeFilter;
    }

    function updateUserList() {
        if (!isAdmin) return;
        const list = document.getElementById('user-names');
        if (!list) return;
        list.innerHTML = '';
        for (const username in users) {
            if (username === ADMIN_USERNAME) continue;
            const li = document.createElement('li');
            li.className = 'user-item';
            if (username === currentUser) li.classList.add('active');

            const nameSpan = document.createElement('span');
            nameSpan.textContent = username;
            nameSpan.style.cursor = 'pointer';
            nameSpan.addEventListener('click', () => { currentUser = username; refreshUI(); });
            li.appendChild(nameSpan);

            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'user-item-actions';

            const editBtn = document.createElement('button');
            editBtn.className = 'btn btn-warning btn-sm';
            editBtn.textContent = currentLang === 'ar' ? 'تعديل' : 'Edit';
            editBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const u = users[username];
                document.getElementById('username').value = u.name;
                document.getElementById('birthdate').value = u.birthdate;
                document.getElementById('user-password').value = u.password;
                document.getElementById('user-whatsapp').value = u.whatsapp || '';
                document.getElementById('edit-username').value = username;
                document.getElementById('user-submit-btn').textContent = t('update');
                document.getElementById('cancel-edit').style.display = 'inline-block';
            });

            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'btn btn-danger btn-sm';
            deleteBtn.textContent = t('delete');
            deleteBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const ok = await showConfirm(t('confirm_delete_user', { name: username }), t('delete'));
                if (!ok) return;
                pushState();
                delete users[username];
                vacations = vacations.filter(v => v.username !== username);
                requests = requests.filter(r => r.username !== username);
                notifications = notifications.filter(notification => notification.recipient !== username);
                permissions = permissions.filter(p => p.username !== username);
                logAction('delete_user', username);
                if (currentUser === username) currentUser = Object.keys(users)[0] || null;
                await saveData();
                refreshUI();
            });

            actionsDiv.appendChild(editBtn);
            actionsDiv.appendChild(deleteBtn);
            li.appendChild(actionsDiv);
            list.appendChild(li);
        }
    }

    function renderMyRequests() {
        const container = document.getElementById('my-requests-container');
        if (!container || !currentUser) return;
        const title = document.getElementById('my-requests-title');
        if (title) title.textContent = isAdmin ? t('all_requests') : t('my_requests');
        const visibleRequests = requests.filter(request => isAdmin || request.username === currentUser)
            .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
        if (visibleRequests.length === 0) {
            container.innerHTML = `<p style="color:var(--dark);">${t('no_requests')}</p>`;
            return;
        }
        container.innerHTML = visibleRequests.map(r => {
            return `
                <div class="request-item">
                    <div class="request-item-header">
                        <strong>${isAdmin ? `👤 ${r.username} — ` : ''}${r.type}</strong>
                        <span class="status-badge status-${r.status}">${t(r.status)}</span>
                    </div>
                    <div class="request-item-dates">📅 ${r.dates.length} ${t('days_count')}: ${r.dates.join(' , ')}</div>
                    <div style="font-size:12px; color:var(--dark);">
                        ${t('request_submitted_at')}: ${new Date(r.submittedAt).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US')}
                    </div>
                    ${r.status === 'pending' && !isAdmin ? `<div class="request-item-actions">
                        <button class="btn btn-danger btn-sm cancel-request" data-id="${r.id}">${t('cancel_request')}</button>
                    </div>` : ''}
                    ${r.reviewNote ? `<div class="request-note">${t('review_note')}: ${r.reviewNote}</div>` : ''}
                </div>`;
        }).join('');

        container.querySelectorAll('.cancel-request').forEach(btn => {
            btn.addEventListener('click', async () => {
                const ok = await showConfirm(t('confirm_cancel_request'), t('cancel_request'), '⚠️');
                if (!ok) return;
                pushState();
                const request = requests.find(r => r.id === btn.dataset.id);
                requests = requests.filter(r => r.id !== btn.dataset.id);
                if (request) {
                    addNotification(ADMIN_USERNAME, 'request_cancelled', {
                        username: users[currentUser] ? users[currentUser].name : currentUser,
                        leaveType: request.type
                    }, request.id);
                }
                logAction('reject_request', `إلغاء ذاتي للطلب ${btn.dataset.id}`);
                await saveData();
                refreshUI();
            });
        });
    }

    function renderPendingRequests() {
        if (!isAdmin) return;
        const container = document.getElementById('pending-requests-container');
        if (!container) return;
        const pending = requests.filter(r => r.status === 'pending')
                                .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
        if (pending.length === 0) {
            container.innerHTML = `<p style="color:var(--dark);">${t('no_pending')}</p>`;
            return;
        }
        container.innerHTML = pending.map(r => `
            <div class="request-item">
                <div class="request-item-header">
                    <strong>👤 ${r.username} — ${r.type}</strong>
                    <span class="status-badge status-pending">${t('pending')}</span>
                </div>
                <div class="request-item-dates">📅 ${r.dates.length} ${t('days_count')}: ${r.dates.join(' , ')}</div>
                <div style="font-size:12px; color:var(--dark);">
                    ${t('request_submitted_at')}: ${new Date(r.submittedAt).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US')}
                </div>
                <div class="request-item-actions">
                    <button class="btn btn-success btn-sm approve-req" data-id="${r.id}">${t('approve')}</button>
                    <button class="btn btn-danger btn-sm reject-req" data-id="${r.id}">${t('reject')}</button>
                </div>
            </div>`).join('');

        container.querySelectorAll('.approve-req').forEach(b => b.addEventListener('click', async () => {
            const req = requests.find(r => r.id === b.dataset.id);
            const note = await showPrompt(t('note_optional'), '', `${t('approve')} - ${req.username}`, '✅');
            if (note === null) return;
            await approveRequest(b.dataset.id, note);
        }));
        container.querySelectorAll('.reject-req').forEach(b => b.addEventListener('click', async () => {
            const note = await showPrompt(t('reject_reason'), '', t('reject'), '❌');
            if (note === null) return;
            await rejectRequest(b.dataset.id, note);
        }));
    }

    async function approveRequest(id, note = '') {
        const req = requests.find(r => r.id === id);
        if (!req || req.status !== 'pending') return;
        req.status = 'approved';
        req.reviewedAt = new Date().toISOString();
        req.reviewedBy = currentUser;
        req.reviewNote = note;
        addNotification(req.username, 'request_approved', { leaveType: req.type }, req.id);
        req.dates.forEach(d => {
            if (!vacations.some(v => v.username === req.username && v.date === d))
                vacations.push({ username: req.username, date: d, type: req.type });
        });
        logAction('approve_request', `${req.username} - ${req.type} - ${req.dates.length} يوم`);
        await saveData();

        const empPhone = (users[req.username] && users[req.username].whatsapp) || whatsappNumber;
        if (empPhone) await sendWhatsAppNotification(empPhone, buildApprovalMessage(req));

        showToast(t('request_approved'), 'success');
        refreshUI();
    }

    async function rejectRequest(id, note = '') {
        const req = requests.find(r => r.id === id);
        if (!req || req.status !== 'pending') return;
        req.status = 'rejected';
        req.reviewedAt = new Date().toISOString();
        req.reviewedBy = currentUser;
        req.reviewNote = note;
        addNotification(req.username, 'request_rejected', {
            leaveType: req.type,
            note
        }, req.id);
        logAction('reject_request', `${req.username} - ${req.type} - ${req.dates.length} يوم`);
        await saveData();

        const empPhone = (users[req.username] && users[req.username].whatsapp) || whatsappNumber;
        if (empPhone) await sendWhatsAppNotification(empPhone, buildRejectionMessage(req));

        showToast(t('request_rejected'), 'warning');
        refreshUI();
    }

    function renderPermissions() {
        const tbody = document.querySelector('#permission-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        const employeeHeader = document.getElementById('permission-employee-header');
        if (employeeHeader) employeeHeader.hidden = !isAdmin;
        const pending = permissions.filter(permission => permission.status === 'pending');
        const pendingBadge = document.getElementById('pending-permissions-badge');
        if (pendingBadge) {
            pendingBadge.textContent = pending.length > 99 ? '99+' : String(pending.length);
            pendingBadge.style.display = isAdmin && pending.length > 0 ? 'inline-block' : 'none';
        }
        renderPendingPermissions(pending);

        const visiblePermissions = permissions
            .filter(permission => isAdmin || permission.username === currentUser)
            .sort((a, b) => b.date.localeCompare(a.date));
        visiblePermissions.forEach(p => {
            const row = tbody.insertRow();
            if (isAdmin) row.insertCell().textContent = p.username;
            const dateCell = hijriEnabled
                ? `${p.date}<br><small style="color:var(--dark);">${toHijri(p.date)}</small>`
                : p.date;
            row.insertCell().innerHTML = dateCell;
            row.insertCell().textContent = p.type === 'mission'
                ? t('mission')
                : `${t('permission_two_hours')} - ${t(p.session === 'صباحي' ? 'morning' : 'evening')}`;
            row.insertCell().textContent = p.type === 'mission' ? t('full_day') : t('two_hours');
            const statusCell = row.insertCell();
            const status = p.status || 'approved';
            const statusBadge = document.createElement('span');
            statusBadge.className = `status-badge status-${status}`;
            statusBadge.textContent = t(status);
            statusCell.appendChild(statusBadge);
            const deleteCell = row.insertCell();
            deleteCell.innerHTML = `<button class="btn btn-danger btn-sm del-perm" data-id="${p.id}">X</button>`;
        });
        tbody.parentElement.parentElement.querySelectorAll('.del-perm').forEach(btn => {
            btn.addEventListener('click', async () => {
                const ok = await showConfirm(t('confirm_delete_permission'), t('delete'), '⚠️');
                if (!ok) return;
                pushState();
                const permission = permissions.find(p => p.id === btn.dataset.id);
                if (!isAdmin && permission && permission.status === 'pending') {
                    addNotification(ADMIN_USERNAME, 'permission_cancelled', {
                        username: users[currentUser].name || currentUser,
                        permissionKind: permission.type,
                        session: permission.session,
                        date: permission.date
                    }, permission.id);
                }
                permissions = permissions.filter(p => p.id !== btn.dataset.id);
                logAction('delete_permission', btn.dataset.id);
                await saveData();
                refreshUI();
            });
        });
    }

    function renderPendingPermissions(pending) {
        if (!isAdmin) return;
        const container = document.getElementById('pending-permissions-container');
        if (!container) return;
        container.replaceChildren();
        if (pending.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'request-item-dates';
            empty.textContent = t('no_pending_permissions');
            container.appendChild(empty);
            return;
        }

        pending.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach(permission => {
            const item = document.createElement('article');
            item.className = 'request-item';

            const header = document.createElement('div');
            header.className = 'request-item-header';
            const title = document.createElement('strong');
            const employeeName = users[permission.username]?.name || permission.username;
            const permissionLabel = permission.type === 'mission'
                ? t('mission')
                : `${t('permission_two_hours')} - ${t(permission.session === 'صباحي' ? 'morning' : 'evening')}`;
            title.textContent = `👤 ${employeeName} — ${permissionLabel}`;
            const status = document.createElement('span');
            status.className = 'status-badge status-pending';
            status.textContent = t('pending');
            header.append(title, status);
            item.appendChild(header);

            const date = document.createElement('div');
            date.className = 'request-item-dates';
            date.textContent = `${t('date')}: ${permission.date}`;
            item.appendChild(date);

            const submitted = document.createElement('div');
            submitted.className = 'notification-list-meta';
            submitted.textContent = `${t('request_submitted_at')}: ${new Date(permission.createdAt).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US')}`;
            item.appendChild(submitted);

            const actions = document.createElement('div');
            actions.className = 'request-item-actions';
            const approveButton = document.createElement('button');
            approveButton.type = 'button';
            approveButton.className = 'btn btn-success btn-sm';
            approveButton.textContent = t('approve');
            approveButton.addEventListener('click', async () => {
                const note = await showPrompt(
                    t('note_optional'), '', `${t('approve')} - ${employeeName}`, '✅');
                if (note === null) return;
                await approvePermission(permission.id, note);
            });
            const rejectButton = document.createElement('button');
            rejectButton.type = 'button';
            rejectButton.className = 'btn btn-danger btn-sm';
            rejectButton.textContent = t('reject');
            rejectButton.addEventListener('click', async () => {
                const note = await showPrompt(t('reject_reason'), '', t('reject'), '❌');
                if (note === null) return;
                await rejectPermission(permission.id, note);
            });
            actions.append(approveButton, rejectButton);
            item.appendChild(actions);
            container.appendChild(item);
        });
    }

    async function approvePermission(id, note = '') {
        const permission = permissions.find(item => item.id === id);
        if (!permission || permission.status !== 'pending') return;
        permission.status = 'approved';
        permission.reviewedAt = new Date().toISOString();
        permission.reviewedBy = currentUser;
        permission.reviewNote = note;
        addNotification(permission.username, 'permission_approved', {
            permissionKind: permission.type,
            session: permission.session,
            date: permission.date,
            note
        }, permission.id);
        logAction('approve_permission', `${permission.username} - ${permission.type} - ${permission.date}`);
        await saveData();
        showToast(t('request_approved'), 'success');
        refreshUI();
    }

    async function rejectPermission(id, note = '') {
        const permission = permissions.find(item => item.id === id);
        if (!permission || permission.status !== 'pending') return;
        permission.status = 'rejected';
        permission.reviewedAt = new Date().toISOString();
        permission.reviewedBy = currentUser;
        permission.reviewNote = note;
        addNotification(permission.username, 'permission_rejected', {
            permissionKind: permission.type,
            session: permission.session,
            date: permission.date,
            note
        }, permission.id);
        logAction('reject_permission', `${permission.username} - ${permission.type} - ${permission.date}`);
        await saveData();
        showToast(t('request_rejected'), 'warning');
        refreshUI();
    }

    async function submitPermission(session, dateStr) {
        if (!currentUser) { await showAlert(t('error'), t('error'), '❌'); return false; }
        if (!isWorkingDay(dateStr)) { await showAlert(t('not_working_day'), t('alert'), '⚠️'); return false; }
        if (permissions.some(p => p.username === currentUser && p.type === 'mission' &&
            p.date === dateStr && p.status !== 'rejected')) {
            await showAlert(t('date_conflict', { date: dateStr }), t('alert'), '⚠️');
            return false;
        }
        const weekKey = getWeekKey(dateStr);
        const exists = permissions.some(p => p.username === currentUser && p.type !== 'mission' &&
            p.weekKey === weekKey && p.status !== 'rejected');
        if (exists) { await showAlert(t('permission_weekly_limit'), t('permissions'), '⏰'); return false; }
        pushState();
        const createdAt = new Date().toISOString();
        permissions.push({
            id: generateId(), username: currentUser, date: dateStr, type: 'permission',
            session, weekKey, createdAt,
            status: isAdmin ? 'approved' : 'pending',
            reviewedAt: isAdmin ? createdAt : null,
            reviewedBy: isAdmin ? currentUser : null,
            reviewNote: ''
        });
        if (!isAdmin) {
            addNotification(ADMIN_USERNAME, 'new_permission', {
                username: users[currentUser].name || currentUser,
                permissionKind: 'permission',
                session,
                date: dateStr
            });
        }
        logAction('add_permission', `${session} - ${dateStr}`);
        await saveData();
        showToast(isAdmin ? t('permission_added') : t('permission_request_submitted'), 'success');
        refreshUI();
        return true;
    }

    async function submitMissions(dates) {
        if (!currentUser) { await showAlert(t('error'), t('error'), '❌'); return false; }
        const uniqueDates = [...new Set(dates)].sort();
        for (const date of uniqueDates) {
            if (!isWorkingDay(date)) { await showAlert(t('not_working_day'), t('alert'), '⚠️'); return false; }
            if (permissions.some(permission => permission.username === currentUser &&
                permission.date === date && permission.status !== 'rejected')) {
                await showAlert(t('date_conflict', { date }), t('alert'), '⚠️');
                return false;
            }
        }

        pushState();
        uniqueDates.forEach(date => {
            const createdAt = new Date().toISOString();
            permissions.push({
                id: generateId(), username: currentUser, date,
                type: 'mission', session: 'مأمورية', createdAt,
                status: isAdmin ? 'approved' : 'pending',
                reviewedAt: isAdmin ? createdAt : null,
                reviewedBy: isAdmin ? currentUser : null,
                reviewNote: ''
            });
        });
        if (!isAdmin) {
            uniqueDates.forEach(date => addNotification(ADMIN_USERNAME, 'new_mission', {
                username: users[currentUser].name || currentUser,
                date
            }));
        }
        logAction('add_permission', `مأمورية - ${uniqueDates.join('، ')}`);
        await saveData();
        showToast(isAdmin ? t('mission_added') : t('mission_request_submitted'), 'success');
        refreshUI();
        return true;
    }

    function getHolidayKind(holiday) {
        return holiday && holiday.type === 'emergency' ? 'emergency' : 'official';
    }

    function createHolidayListItem(h, editable = false) {
        const li = document.createElement('li');
        const details = document.createElement('div');
        details.className = 'holiday-details';
        const title = document.createElement('strong');
        title.textContent = `📅 ${h.date} — ${h.name}`;
        details.appendChild(title);

        const kind = getHolidayKind(h);
        const kindLabel = document.createElement('span');
        kindLabel.className = `holiday-kind ${kind}`;
        kindLabel.textContent = t(kind === 'emergency' ? 'emergency_holiday' : 'official_holiday');
        details.appendChild(kindLabel);
        if (kind === 'emergency' && h.reason) {
            const reason = document.createElement('small');
            reason.textContent = t('holiday_reason_label', { reason: h.reason });
            details.appendChild(reason);
        }

        li.appendChild(details);
        if (!editable) return li;

        const actions = document.createElement('div');
        actions.className = 'holiday-actions';
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'btn btn-secondary btn-sm';
        editButton.textContent = t('edit_holiday');
        editButton.addEventListener('click', () => startEditHoliday(h));

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'btn btn-danger btn-sm';
        deleteButton.textContent = t('delete');
        deleteButton.addEventListener('click', async () => {
            const ok = await showConfirm(t('confirm_delete_holiday'), t('delete'), '⚠️');
            if (!ok) return;
            pushState();
            holidays = holidays.filter(item => item.date !== h.date);
            notifyEmployees('holiday_deleted', {
                holidayName: h.name,
                date: h.date,
                holidayKind: getHolidayKind(h),
                reason: h.reason || ''
            });
            logAction('delete_holiday', h.date);
            if (editingHolidayDate === h.date) resetHolidayForm();
            await saveData();
            reinitAllFlatpickr();
            refreshUI();
        });
        actions.append(editButton, deleteButton);
        li.appendChild(actions);
        return li;
    }

    function renderHolidaysList(list, items, editable = false) {
        if (!list) return;
        list.replaceChildren();
        const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
        if (sorted.length === 0) {
            const emptyItem = document.createElement('li');
            emptyItem.style.justifyContent = 'center';
            emptyItem.style.color = 'var(--dark)';
            emptyItem.textContent = t('no_holidays');
            list.appendChild(emptyItem);
            return;
        }
        sorted.forEach(h => list.appendChild(createHolidayListItem(h, editable)));
    }

    function renderHolidays() {
        renderHolidaysList(document.getElementById('holidays-list'), holidays, true);
    }

    function renderEmployeeHolidays() {
        const list = document.getElementById('employee-holidays-list');
        if (!list) return;
        const officialCount = holidays.filter(h => getHolidayKind(h) === 'official').length;
        const emergencyCount = holidays.filter(h => getHolidayKind(h) === 'emergency').length;
        const totalEl = document.getElementById('holiday-stat-total');
        const officialEl = document.getElementById('holiday-stat-official');
        const emergencyEl = document.getElementById('holiday-stat-emergency');
        if (totalEl) totalEl.textContent = holidays.length;
        if (officialEl) officialEl.textContent = officialCount;
        if (emergencyEl) emergencyEl.textContent = emergencyCount;

        const filterSelect = document.getElementById('employee-holiday-type-filter');
        const filterKind = filterSelect ? filterSelect.value : 'all';
        const filtered = filterKind === 'all'
            ? holidays
            : holidays.filter(h => getHolidayKind(h) === filterKind);
        renderHolidaysList(list, filtered, false);
    }

    function updateHolidayFormMode() {
        const isEmergency = document.getElementById('holiday-kind').value === 'emergency';
        const reasonWrap = document.getElementById('holiday-reason-wrap');
        const reasonInput = document.getElementById('holiday-reason');
        reasonWrap.hidden = !isEmergency;
        reasonInput.required = isEmergency;
    }

    function startEditHoliday(holiday) {
        editingHolidayDate = holiday.date;
        document.getElementById('holiday-name').value = holiday.name;
        document.getElementById('holiday-kind').value = holiday.type === 'emergency' ? 'emergency' : 'official';
        document.getElementById('holiday-reason').value = holiday.reason || '';
        const dateInput = document.getElementById('holiday-date');
        if (dateInput._flatpickr) dateInput._flatpickr.setDate(holiday.date, true, 'Y-m-d');
        else dateInput.value = holiday.date;
        updateHolidayFormMode();
        document.getElementById('holiday-submit').textContent = t('update_holiday');
        document.getElementById('holiday-submit').setAttribute('data-i18n', 'update_holiday');
        document.getElementById('holiday-cancel-edit').hidden = false;
        document.getElementById('holiday-name').focus();
    }

    function resetHolidayForm() {
        editingHolidayDate = null;
        document.getElementById('holiday-form').reset();
        const dateInput = document.getElementById('holiday-date');
        if (dateInput._flatpickr) dateInput._flatpickr.clear();
        document.getElementById('holiday-submit').textContent = t('add');
        document.getElementById('holiday-submit').setAttribute('data-i18n', 'add');
        document.getElementById('holiday-cancel-edit').hidden = true;
        updateHolidayFormMode();
    }

    async function addHoliday(name, dateStr, type, reason) {
        if (holidays.some(h => h.date === dateStr)) {
            await showAlert(t('holiday_exists'), t('alert'), '⚠️');
            return false;
        }
        pushState();
        holidays.push({ date: dateStr, name, type, reason: type === 'emergency' ? reason : '' });
        notifyEmployees('holiday_added', {
            holidayName: name,
            date: dateStr,
            holidayKind: type,
            reason: type === 'emergency' ? reason : ''
        });
        logAction('add_holiday', `${name} - ${dateStr}`);
        await saveData();
        reinitAllFlatpickr();
        showToast(t('holiday_added'), 'success');
        refreshUI();
        return true;
    }

    async function updateHoliday(originalDate, name, dateStr, type, reason) {
        if (holidays.some(h => h.date === dateStr && h.date !== originalDate)) {
            await showAlert(t('holiday_exists'), t('alert'), '⚠️');
            return false;
        }
        const existing = holidays.find(h => h.date === originalDate);
        if (!existing) {
            await showAlert(t('holiday_not_found'), t('alert'), '⚠️');
            resetHolidayForm();
            return false;
        }
        pushState();
        Object.assign(existing, { date: dateStr, name, type, reason: type === 'emergency' ? reason : '' });
        notifyEmployees('holiday_updated', {
            holidayName: name,
            date: dateStr,
            holidayKind: type,
            reason: type === 'emergency' ? reason : ''
        });
        logAction('edit_holiday', `${originalDate} -> ${dateStr}`);
        await saveData();
        reinitAllFlatpickr();
        showToast(t('holiday_updated'), 'success');
        refreshUI();
        return true;
    }

    function renderAuditLog() {
        const tbody = document.querySelector('#audit-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        const filtered = auditLog
            .filter(e => !auditFilter ||
                e.actor.toLowerCase().includes(auditFilter.toLowerCase()) ||
                (ACTION_LABELS[e.action] || e.action).includes(auditFilter) ||
                (e.details || '').toLowerCase().includes(auditFilter.toLowerCase()))
            .slice().reverse();
        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;">${t('no_data')}</td></tr>`;
            return;
        }
        filtered.forEach(e => {
            const row = tbody.insertRow();
            row.innerHTML = `
                <td>${new Date(e.timestamp).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US')}</td>
                <td>${e.actor}</td>
                <td><span class="action-tag">${ACTION_LABELS[e.action] || e.action}</span></td>
                <td>${e.details || ''}</td>`;
        });
    }

    function updateCharts() {
        const typeEl = document.getElementById('typeChart');
        const monthEl = document.getElementById('monthlyChart');
        if (!typeEl || !monthEl) return;

        populateReportFilters();
        const filtered = getReportVacations();
        const reportStats = {
            days: filtered.length,
            employees: new Set(filtered.map(vacation => vacation.username)).size,
            types: new Set(filtered.map(vacation => vacation.type)).size
        };
        Object.entries(reportStats).forEach(([key, value]) => {
            const stat = document.getElementById(`report-stat-${key}`);
            if (stat) stat.textContent = value;
        });

        const chartGrid = document.getElementById('reports-chart-grid');
        const yearlyPanel = document.querySelector('.report-yearly-panel');
        const emptyState = document.getElementById('reports-empty-state');
        const titleEl = document.getElementById('chart-fiscal-title');
        if (titleEl) {
            titleEl.textContent = reportFiscalYear === 'all'
                ? t('all_years')
                : t('fiscal_year') + ': ' + getFiscalYearLabel(Number(reportFiscalYear));
        }
        const hasData = filtered.length > 0;
        if (chartGrid) chartGrid.hidden = !hasData;
        if (yearlyPanel) yearlyPanel.hidden = !hasData;
        if (emptyState) emptyState.hidden = hasData;
        if (!hasData) {
            if (typeChartInstance) typeChartInstance.destroy();
            if (monthlyChartInstance) monthlyChartInstance.destroy();
            if (yearlyChartInstance) yearlyChartInstance.destroy();
            typeChartInstance = monthlyChartInstance = yearlyChartInstance = null;
            return;
        }

        const typeCounts = {};
        filtered.forEach(v => { typeCounts[v.type] = (typeCounts[v.type] || 0) + 1; });
        const typeLabels = Object.keys(typeCounts);
        const ctx1 = typeEl.getContext('2d');
        if (typeChartInstance) typeChartInstance.destroy();
        typeChartInstance = new Chart(ctx1, {
            type: typeLabels.length === 1 ? 'bar' : 'doughnut',
            data: {
                labels: typeLabels,
                datasets: [{
                    data: Object.values(typeCounts),
                    backgroundColor: ['#007bff','#28a745','#ffc107','#dc3545','#6f42c1','#fd7e14']
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: typeLabels.length === 1 ? 'y' : 'x',
                plugins: { legend: { position: 'bottom' } },
                scales: typeLabels.length === 1 ? { x: { beginAtZero: true, ticks: { stepSize: 1 } } } : {}
            }
        });

        const monthly = new Array(12).fill(0);
        filtered.forEach(v => { monthly[new Date(v.date).getMonth()]++; });
        const ctx2 = monthEl.getContext('2d');
        if (monthlyChartInstance) monthlyChartInstance.destroy();
        monthlyChartInstance = new Chart(ctx2, {
            type: 'bar',
            data: {
                labels: currentLang === 'ar'
                    ? ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']
                    : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
                datasets: [{ label: t('monthly_vacations'), data: monthly, backgroundColor: '#007bff' }]
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
        });

        renderYearlyChart(filtered);
    }

    function populateReportFilters() {
        populateFiscalYearFilter(document.getElementById('reports-year-filter'), reportFiscalYear);
        const employeeSelect = document.getElementById('reports-employee-filter');
        if (!employeeSelect || !isAdmin) return;

        const usernames = Object.keys(users).filter(username => username !== ADMIN_USERNAME);
        employeeSelect.innerHTML = '';
        const allOption = document.createElement('option');
        allOption.value = 'all';
        allOption.textContent = t('all_employees');
        employeeSelect.appendChild(allOption);
        usernames.sort((a, b) => a.localeCompare(b)).forEach(username => {
            const option = document.createElement('option');
            option.value = username;
            option.textContent = username;
            employeeSelect.appendChild(option);
        });
        if (reportEmployeeFilter !== 'all' && !usernames.includes(reportEmployeeFilter)) {
            reportEmployeeFilter = 'all';
        }
        employeeSelect.value = reportEmployeeFilter;
    }

    function getReportVacations() {
        return filterVacationsByYear(reportFiscalYear)
            .filter(vacation => isAdmin || vacation.username === currentUser)
            .filter(vacation => !isAdmin || reportEmployeeFilter === 'all' || vacation.username === reportEmployeeFilter)
            .filter(vacation => !isAdmin || !reportEmployeeSearch ||
                vacation.username.toLocaleLowerCase().includes(reportEmployeeSearch.toLocaleLowerCase()))
            .filter(vacation => reportTypeFilter === 'all' || vacation.type === reportTypeFilter);
    }

    function renderYearlyChart(filteredVacations = []) {
        const ctx = document.getElementById('yearlyChart');
        if (!ctx) return;
        const byYear = {};
        filteredVacations.forEach(v => {
            const fy = getFiscalYear(v.date);
            if (!byYear[fy]) byYear[fy] = { اعتيادية: 0, عارضة: 0, مرضية: 0, أخرى: 0 };
            if (['اعتيادية','عارضة','مرضية'].includes(v.type)) byYear[fy][v.type]++;
            else byYear[fy]['أخرى']++;
        });
        const years = Object.keys(byYear).map(Number).sort((a, b) => a - b);
        const labels = years.map(y => getFiscalYearLabel(y));
        const datasets = [
            { label: currentLang === 'ar' ? 'اعتيادية' : 'Regular', data: years.map(y => byYear[y].اعتيادية),
              borderColor: '#007bff', backgroundColor: 'rgba(0,123,255,0.1)', tension: 0.3, fill: true },
            { label: currentLang === 'ar' ? 'عارضة' : 'Casual', data: years.map(y => byYear[y].عارضة),
              borderColor: '#28a745', backgroundColor: 'rgba(40,167,69,0.1)', tension: 0.3, fill: true },
            { label: currentLang === 'ar' ? 'مرضية' : 'Sick', data: years.map(y => byYear[y].مرضية),
              borderColor: '#dc3545', backgroundColor: 'rgba(220,53,69,0.1)', tension: 0.3, fill: true },
            { label: currentLang === 'ar' ? 'أخرى' : 'Other', data: years.map(y => byYear[y].أخرى),
              borderColor: '#ffc107', backgroundColor: 'rgba(255,193,7,0.1)', tension: 0.3, fill: true }
        ];
        if (yearlyChartInstance) yearlyChartInstance.destroy();
        yearlyChartInstance = new Chart(ctx, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { position: 'bottom' } },
                scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
            }
        });
    }

    function renderAdminSummary() {
        if (!isAdmin) return;

        const userNames = Object.keys(users).filter(u => u !== ADMIN_USERNAME);
        const dashboardStats = {
            'total-users': userNames.length,
            'total-vacations': vacations.length,
            'pending-requests': requests.filter(request => request.status === 'pending').length,
            'total-permissions': permissions.filter(isPermissionApproved).length
        };
        Object.entries(dashboardStats).forEach(([key, value]) => {
            const stat = document.getElementById(`stat-${key}`);
            if (stat) stat.textContent = value;
        });

        populateFiscalYearFilter(document.getElementById('summary-fiscal-year'), summaryFiscalYear);

        const employeeSelect = document.getElementById('summary-employee-filter');
        if (employeeSelect) {
            employeeSelect.innerHTML = '';
            const allOption = document.createElement('option');
            allOption.value = 'all';
            allOption.textContent = t('all_employees');
            employeeSelect.appendChild(allOption);
            userNames.slice().sort((a, b) => a.localeCompare(b)).forEach(uname => {
                const option = document.createElement('option');
                option.value = uname;
                option.textContent = uname;
                employeeSelect.appendChild(option);
            });
            if (summaryEmployeeFilter !== 'all' && !userNames.includes(summaryEmployeeFilter)) {
                summaryEmployeeFilter = 'all';
            }
            employeeSelect.value = summaryEmployeeFilter;
        }

        const filteredUsers = userNames
            .filter(uname => (summaryEmployeeFilter === 'all' || uname === summaryEmployeeFilter) &&
                (!summaryFilter || uname.toLowerCase().includes(summaryFilter.toLowerCase())))
            .sort();
        const filteredUserSet = new Set(filteredUsers);
        const matchesFiscalYear = date => summaryFiscalYear === 'all' ||
            getFiscalYear(date) === Number(summaryFiscalYear);
        const filteredVac = vacations.filter(v =>
            filteredUserSet.has(v.username) && matchesFiscalYear(v.date));
        const filteredPerm = permissions.filter(p =>
            isPermissionApproved(p) && filteredUserSet.has(p.username) && matchesFiscalYear(p.date));
        const filteredRequests = requests.filter(r => filteredUserSet.has(r.username) &&
            (summaryFiscalYear === 'all' || (Array.isArray(r.dates) && r.dates.some(matchesFiscalYear))));

        const reportStats = {
            users: filteredUsers.length,
            vacations: filteredVac.length,
            pending: filteredRequests.filter(r => r.status === 'pending').length,
            permissions: filteredPerm.length
        };
        Object.entries(reportStats).forEach(([key, value]) => {
            const stat = document.getElementById(`summary-stat-${key}`);
            if (stat) stat.textContent = value;
        });

        const vacationCounts = new Map();
        filteredVac.forEach(v => vacationCounts.set(v.username, (vacationCounts.get(v.username) || 0) + 1));
        const top = filteredUsers.map(uname => ({
            name: uname, count: vacationCounts.get(uname) || 0
        })).sort((a, b) => b.count - a.count).slice(0, 10);

        const topBody = document.querySelector('#top-users-table tbody');
        if (topBody) {
            topBody.innerHTML = '';
            top.forEach((u, i) => {
                const row = topBody.insertRow();
                row.innerHTML = `<td>${i + 1}</td><td>${u.name}</td><td>${u.count}</td>`;
            });
        }

        const summaryBody = document.querySelector('#summary-table tbody');
        if (!summaryBody) return;
        summaryBody.innerHTML = '';
        filteredUsers.forEach(uname => {
                const u = users[uname];
                const age = calculateAge(u.birthdate);
                const alloc = getAllocatedDays(u.birthdate);
                const uv = filteredVac.filter(v => v.username === uname);
                const usedR = uv.filter(v => v.type === 'اعتيادية').length;
                const usedC = uv.filter(v => v.type === 'عارضة').length;
                const usedS = uv.filter(v => v.type === 'مرضية').length;
                const permCount = filteredPerm.filter(p => p.username === uname).length;

                const row = summaryBody.insertRow();
                row.innerHTML = `
                    <td>${uname}</td><td>${age}</td>
                    <td>${alloc}</td><td>${usedR}</td><td>${Math.max(alloc - usedR, 0)}</td>
                    <td>${usedC}</td><td>${Math.max(CASUAL_DAYS - usedC, 0)}</td>
                    <td>${usedS}</td><td>${Math.max(SICK_DAYS - usedS, 0)}</td>
                    <td>${permCount}</td>`;
            });

        populateAdminMonthlyFilters();
        renderAdminMonthlyReport(filteredUserSet, matchesFiscalYear);
    }

    function populateAdminMonthlyFilters() {
        const yearSelect = document.getElementById('admin-monthly-year');
        const monthSelect = document.getElementById('admin-monthly-month');
        if (!yearSelect || !monthSelect) return;

        const years = [...new Set(vacations
            .map(v => Number(String(v.date).slice(0, 4)))
            .filter(Number.isFinite))].sort((a, b) => b - a);
        yearSelect.innerHTML = '';
        const allYearsOption = document.createElement('option');
        allYearsOption.value = 'all';
        allYearsOption.textContent = t('all_years');
        yearSelect.appendChild(allYearsOption);
        years.forEach(year => {
            const option = document.createElement('option');
            option.value = String(year);
            option.textContent = String(year);
            yearSelect.appendChild(option);
        });
        if (adminMonthlyYear !== 'all' && !years.includes(Number(adminMonthlyYear))) {
            adminMonthlyYear = 'all';
        }
        yearSelect.value = adminMonthlyYear;

        const months = currentLang === 'ar'
            ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
            : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        monthSelect.innerHTML = '';
        const allMonthsOption = document.createElement('option');
        allMonthsOption.value = 'all';
        allMonthsOption.textContent = t('all_months');
        monthSelect.appendChild(allMonthsOption);
        months.forEach((month, index) => {
            const option = document.createElement('option');
            option.value = String(index + 1);
            option.textContent = month;
            monthSelect.appendChild(option);
        });
        monthSelect.value = adminMonthlyMonth;
    }

    function renderAdminMonthlyReport(filteredUserSet, matchesFiscalYear) {
        const tbody = document.querySelector('#admin-monthly-table tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        const groups = new Map();
        vacations.forEach(vacation => {
            if (!filteredUserSet.has(vacation.username) || !matchesFiscalYear(vacation.date)) return;
            const [yearText, monthText] = String(vacation.date).split('-');
            const year = Number(yearText);
            const month = Number(monthText);
            if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return;
            if (adminMonthlyYear !== 'all' && year !== Number(adminMonthlyYear)) return;
            if (adminMonthlyMonth !== 'all' && month !== Number(adminMonthlyMonth)) return;

            const key = JSON.stringify([vacation.username, year, month]);
            if (!groups.has(key)) {
                groups.set(key, { username: vacation.username, year, month, regular: 0, casual: 0, sick: 0, other: 0, total: 0 });
            }
            const group = groups.get(key);
            if (vacation.type === 'اعتيادية') group.regular++;
            else if (vacation.type === 'عارضة') group.casual++;
            else if (vacation.type === 'مرضية') group.sick++;
            else group.other++;
            group.total++;
        });

        const monthNames = currentLang === 'ar'
            ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
            : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const rows = [...groups.values()].sort((a, b) =>
            b.year - a.year || b.month - a.month || a.username.localeCompare(b.username));

        if (rows.length === 0) {
            const cell = tbody.insertRow().insertCell();
            cell.colSpan = 8;
            cell.textContent = t('no_data');
            return;
        }

        rows.forEach(group => {
            const row = tbody.insertRow();
            [group.username, group.year, monthNames[group.month - 1], group.regular,
                group.casual, group.sick, group.other, group.total].forEach(value => {
                row.insertCell().textContent = String(value);
            });
        });
    }

    // ====================== المصادقة ======================
    async function login(username, password) {
        const u = users[username];
        if (!u) return false;
        if (u.password !== password) return false;
        currentUser = username;
        isAdmin = (username === ADMIN_USERNAME);
        sessionStorage.setItem('loggedUser', username);
        return true;
    }

    function logout() {
        logAction('logout', `خروج المستخدم ${currentUser}`);
        stopSessionMonitoring();
        currentUser = null;
        isAdmin = false;
        knownUnreadNotificationIds.clear();
        updateUserGreeting();
        sessionStorage.removeItem('loggedUser');
        document.body.classList.remove('is-admin');
        clearNavState();
        loginSection.style.display = 'block';
        appContent.style.display = 'none';
        document.querySelectorAll('#app-content .app-section').forEach(s => s.classList.remove('active'));
        updateNotificationsBadge();
    }

    function applyDarkMode(enable) {
        darkMode = enable;
        document.body.classList.toggle('dark-mode', enable);
        const btn = document.getElementById('dark-mode-toggle');
        if (btn) btn.textContent = enable ? '☀️' : '🌙';
        localStorage.setItem('darkMode', enable ? '1' : '0');
    }

    function applySaturdayOff(enable) {
        saturdayOff = enable;
        localStorage.setItem('saturdayOff', enable ? '1' : '0');
        reinitAllFlatpickr();
    }

    function performSearch() {
        const query = document.getElementById('search-username').value.trim();
        const resultsDiv = document.getElementById('search-results');
        resultsDiv.innerHTML = '';
        if (!query || !users[query]) {
            resultsDiv.textContent = t('user_not_found');
            return;
        }
        const u = users[query];
        const age = calculateAge(u.birthdate);
        const alloc = getAllocatedDays(u.birthdate);
        const filteredVac = filterVacationsByYear(searchFiscalYear).filter(v => v.username === query);
        const usedRegular = filteredVac.filter(v => v.type === 'اعتيادية').length;
        const usedCasual = filteredVac.filter(v => v.type === 'عارضة').length;
        const usedSick = filteredVac.filter(v => v.type === 'مرضية').length;
        const yearLabel = searchFiscalYear === 'all'
            ? t('all_years') : getFiscalYearLabel(Number(searchFiscalYear));

        let html = `
            <div class="search-result-card">
                <h3>${u.name}</h3>
                <p><strong>${t('age')}:</strong> ${age} ${t('years')}</p>
                <p><strong>${t('fiscal_year')}:</strong> ${yearLabel}</p>
                <p><strong>${t('allocated_regular')}:</strong> ${alloc} ${t('days_count')}</p>
                <p><strong>${t('remaining_regular')}:</strong> ${Math.max(alloc - usedRegular, 0)} ${t('days_count')}</p>
                <p><strong>${t('remaining_casual')}:</strong> ${Math.max(CASUAL_DAYS - usedCasual, 0)} ${t('days_count')}</p>
                <p><strong>${t('remaining_sick')}:</strong> ${Math.max(SICK_DAYS - usedSick, 0)} ${t('days_count')}</p>
                <h4>${t('vacation_log')}:</h4>
                <div class="table-responsive">
                <table><thead><tr><th>${t('date')}</th><th>${t('type')}</th></tr></thead><tbody>`;
        if (filteredVac.length === 0) {
            html += `<tr><td colspan="2">${t('no_data')}</td></tr>`;
        } else {
            filteredVac.forEach(v => { html += `<tr><td>${v.date}</td><td>${v.type}</td></tr>`; });
        }
        html += '</tbody></table></div></div>';
        resultsDiv.innerHTML = html;
    }

    function exportSettings() {
        const settings = { saturdayOff, darkMode, hijriEnabled, notificationSoundEnabled,
                           whatsappNumber, holidays,
                           customShortcuts,
                           sessionTimeoutEnabled, sessionDurationMinutes, sessionWarningMinutes,
                           autoBackupEnabled, backupFrequency,
                           exportedAt: new Date().toISOString() };
        const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `settings_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        logAction('export_data', 'تصدير الإعدادات');
    }

    async function importSettings(file) {
        try {
            const text = await file.text();
            const data = JSON.parse(text);
            pushState();
            if (typeof data.saturdayOff === 'boolean') {
                saturdayOff = data.saturdayOff;
                document.getElementById('saturday-toggle').checked = saturdayOff;
            }
            if (Array.isArray(data.holidays)) holidays = data.holidays;
            if (typeof data.darkMode === 'boolean') applyDarkMode(data.darkMode);
            if (typeof data.hijriEnabled === 'boolean') {
                hijriEnabled = data.hijriEnabled;
                document.getElementById('hijri-toggle').checked = hijriEnabled;
            }
            if (typeof data.notificationSoundEnabled === 'boolean') {
                applyNotificationSound(data.notificationSoundEnabled, false);
            }
            if (typeof data.whatsappNumber === 'string') {
                whatsappNumber = data.whatsappNumber;
                localStorage.setItem('whatsappNumber', whatsappNumber);
                const wi = document.getElementById('whatsapp-number');
                if (wi) wi.value = whatsappNumber;
            }
            if (data.customShortcuts && typeof data.customShortcuts === 'object') {
                customShortcuts = data.customShortcuts;
                await saveCustomShortcuts();
                renderShortcutsEditor();
            }
            if (typeof data.sessionTimeoutEnabled === 'boolean') {
                sessionTimeoutEnabled = data.sessionTimeoutEnabled;
                localStorage.setItem('sessionTimeoutEnabled', sessionTimeoutEnabled ? '1' : '0');
                const st = document.getElementById('session-timeout-toggle');
                if (st) st.checked = sessionTimeoutEnabled;
            }
            if (typeof data.sessionDurationMinutes === 'number') {
                sessionDurationMinutes = data.sessionDurationMinutes;
                localStorage.setItem('sessionDuration', String(sessionDurationMinutes));
                const sd = document.getElementById('session-duration');
                if (sd) sd.value = sessionDurationMinutes;
            }
            if (typeof data.sessionWarningMinutes === 'number') {
                sessionWarningMinutes = data.sessionWarningMinutes;
                localStorage.setItem('sessionWarning', String(sessionWarningMinutes));
                const sw = document.getElementById('session-warning');
                if (sw) sw.value = sessionWarningMinutes;
            }
            if (typeof data.autoBackupEnabled === 'boolean') {
                autoBackupEnabled = data.autoBackupEnabled;
                localStorage.setItem('autoBackupEnabled', autoBackupEnabled ? '1' : '0');
                const ab = document.getElementById('auto-backup-toggle');
                if (ab) ab.checked = autoBackupEnabled;
            }
            if (typeof data.backupFrequency === 'string') {
                backupFrequency = data.backupFrequency;
                localStorage.setItem('backupFrequency', backupFrequency);
                const bf = document.getElementById('backup-frequency');
                if (bf) bf.value = backupFrequency;
            }
            logAction('import_data', 'استيراد الإعدادات');
            await saveData();
            reinitAllFlatpickr();
            showToast(t('imported'), 'success');
            refreshUI();
            updateBackupStatus();
        } catch { await showAlert(t('invalid_file'), t('error'), '❌'); }
    }

    // ====================== ربط الأحداث ======================
    function setupEventListeners() {
        document.getElementById('notifications-button').addEventListener('click', () => navigateTo('notifications'));
        document.getElementById('mark-all-notifications-read').addEventListener('click', markAllNotificationsRead);
        document.getElementById('clear-read-notifications').addEventListener('click', clearReadNotifications);
        document.getElementById('toggle-notification-sound').addEventListener('click', () =>
            applyNotificationSound(!notificationSoundEnabled));
        ['test-notification-sound', 'settings-test-notification-sound'].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) btn.addEventListener('click', () => {
                playNotificationSound('default', true);
                showToast(t('notification_sound_tested'), 'info');
            });
        });
        ['pointerdown', 'keydown'].forEach(evt => {
            document.addEventListener(evt, unlockNotificationAudio, { passive: true });
        });
        if (syncChannel) {
            syncChannel.addEventListener('message', (e) => {
                if (e.data && e.data.type === 'data-updated' && e.data.source !== TAB_SYNC_ID) {
                    syncFromStorage();
                }
            });
        }

        document.getElementById('login-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = document.getElementById('login-username').value.trim();
            const password = document.getElementById('login-password').value;
            if (await login(username, password)) {
                logAction('login', `دخول المستخدم ${username}`);
                loginSection.style.display = 'none';
                appContent.style.display = 'block';
                document.body.classList.toggle('is-admin', isAdmin);
                await refreshUI();
                reinitAllFlatpickr();

                const unreadOnLogin = visibleNotifications().filter(n => !n.readAt);
                syncKnownUnreadNotifications();
                if (unreadOnLogin.length > 0) playSoundForUnreadList(unreadOnLogin);

                if (sessionTimeoutEnabled) startSessionMonitoring();
                if (autoBackupEnabled) { scheduleAutoBackup(); checkAndRunDueBackup(); }
                updateBackupStatus();

                if (isAdmin || !restoreNavState()) {
                    navigateTo(isAdmin ? 'admin-dashboard' : 'user-panel');
                }
            } else {
                await showAlert(t('wrong_credentials'), t('error'), '❌');
            }
        });

        document.getElementById('show-register').addEventListener('click', () => {
            const rf = document.getElementById('register-form');
            rf.style.display = rf.style.display === 'none' ? 'block' : 'none';
        });

        document.getElementById('do-register').addEventListener('click', async () => {
            const name = document.getElementById('reg-username').value.trim();
            const birth = document.getElementById('reg-birthdate').value;
            const pass = document.getElementById('reg-password').value;
            if (!name || !birth || !pass) return await showAlert(t('enter_all_fields'), t('alert'), '⚠️');
            if (users[name]) return await showAlert(t('user_exists'), t('alert'), '⚠️');
            users[name] = { name, birthdate: birth, password: pass };
            addNotification(ADMIN_USERNAME, 'user_registered', { username: name });
            logAction('register', `تسجيل مستخدم ${name}`, name);
            await saveData();
            await showAlert(t('registered'), t('success'), '✅');
            document.getElementById('register-form').style.display = 'none';
        });

        document.getElementById('saturday-toggle').addEventListener('change', (e) => {
            applySaturdayOff(e.target.checked);
            logAction('change_setting', `السبت عطلة: ${e.target.checked}`);
        });
        document.getElementById('dark-mode-toggle').addEventListener('click', () => {
            applyDarkMode(!darkMode);
            logAction('change_setting', `الوضع الداكن: ${darkMode}`);
        });
        document.getElementById('lang-toggle').addEventListener('click', toggleLanguage);
        document.getElementById('hijri-toggle').checked = hijriEnabled;
        document.getElementById('hijri-toggle').addEventListener('change', (e) => applyHijri(e.target.checked));
        document.getElementById('notification-sound-toggle').checked = notificationSoundEnabled;
        document.getElementById('notification-sound-toggle').addEventListener('change', (e) => {
            applyNotificationSound(e.target.checked);
            logAction('change_setting', `صوت الإشعارات: ${e.target.checked}`);
        });

        document.getElementById('export-settings').addEventListener('click', exportSettings);
        document.getElementById('import-settings-btn').addEventListener('click', () =>
            document.getElementById('import-settings').click());
        document.getElementById('import-settings').addEventListener('change', async (e) => {
            const f = e.target.files[0];
            if (f) await importSettings(f);
            e.target.value = '';
        });

        document.getElementById('reset-shortcuts').addEventListener('click', async () => {
            const ok = await showConfirm(t('reset_shortcuts'), t('confirm'), '⚠️');
            if (!ok) return;
            customShortcuts = JSON.parse(JSON.stringify(DEFAULT_SHORTCUTS));
            await saveCustomShortcuts();
            renderShortcutsEditor();
            showToast(t('shortcuts_reset'), 'success');
        });

        const userForm = document.getElementById('user-form');
        userForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = document.getElementById('username').value.trim();
            const birth = document.getElementById('birthdate').value;
            const pass = document.getElementById('user-password').value;
            const whatsapp = document.getElementById('user-whatsapp').value.trim();
            const editMode = document.getElementById('edit-username').value;
            if (!username || !birth || !pass) return;
            if (new Date(birth) > new Date())
                return await showAlert(t('birthdate_future'), t('error'), '❌');

            pushState();
            if (editMode) {
                const oldName = editMode;
                if (oldName !== username && users[username])
                    return await showAlert(t('user_exists'), t('alert'), '⚠️');
                users[username] = { ...users[oldName], name: username, birthdate: birth, password: pass, whatsapp };
                if (oldName !== username) {
                    delete users[oldName];
                    vacations.forEach(v => { if (v.username === oldName) v.username = username; });
                    requests.forEach(r => { if (r.username === oldName) r.username = username; });
                    permissions.forEach(p => { if (p.username === oldName) p.username = username; });
                    if (currentUser === oldName) currentUser = username;
                }
                logAction('edit_user', `تعديل: ${oldName} → ${username}`);
                document.getElementById('cancel-edit').style.display = 'none';
                document.getElementById('user-submit-btn').textContent = t('add');
                document.getElementById('edit-username').value = '';
            } else {
                if (users[username]) return await showAlert(t('user_exists'), t('alert'), '⚠️');
                users[username] = { name: username, birthdate: birth, password: pass, whatsapp };
                logAction('add_user', username);
            }
            await saveData();
            refreshUI();
            userForm.reset();
        });

        document.getElementById('cancel-edit').addEventListener('click', () => {
            document.getElementById('edit-username').value = '';
            document.getElementById('user-submit-btn').textContent = t('add');
            document.getElementById('cancel-edit').style.display = 'none';
            userForm.reset();
        });

        document.getElementById('toggle-user-list').addEventListener('click', () => {
            const lst = document.getElementById('user-list-container');
            lst.style.display = lst.style.display === 'none' ? 'block' : 'none';
        });

        document.getElementById('edit-user-btn').addEventListener('click', () => {
            if (!currentUser || isAdmin) return;
            const u = users[currentUser];
            document.getElementById('username').value = u.name;
            document.getElementById('birthdate').value = u.birthdate;
            document.getElementById('user-password').value = u.password;
            document.getElementById('user-whatsapp').value = u.whatsapp || '';
            document.getElementById('edit-username').value = currentUser;
            document.getElementById('user-submit-btn').textContent = t('update');
            document.getElementById('cancel-edit').style.display = 'inline-block';
            navigateTo('admin-employees');
            goToSubTab('admin-employees', 'tab-manage-users');
        });

        document.getElementById('delete-user-btn').addEventListener('click', async () => {
            if (!currentUser || isAdmin) return;
            const ok = await showConfirm(t('confirm_delete_self', { name: currentUser }), t('delete'), '⚠️');
            if (!ok) return;
            pushState();
            logAction('delete_user', currentUser);
            delete users[currentUser];
            vacations = vacations.filter(v => v.username !== currentUser);
            requests = requests.filter(r => r.username !== currentUser);
            notifications = notifications.filter(notification => notification.recipient !== currentUser);
            permissions = permissions.filter(p => p.username !== currentUser);
            await saveData();
            logout();
        });

        document.getElementById('add-date-field').addEventListener('click', () => addDateField());
        addDateField();

        document.getElementById('add-range').addEventListener('click', async () => {
            const start = document.getElementById('range-start').value;
            const end = document.getElementById('range-end').value;
            if (!start || !end) return await showAlert(t('select_dates'), t('alert'), '⚠️');
            if (new Date(start) > new Date(end)) return await showAlert(t('end_before_start'), t('error'), '❌');
            const dates = [];
            let current = new Date(start);
            const last = new Date(end);
            while (current <= last) {
                const str = current.toISOString().slice(0, 10);
                if (isWorkingDay(str)) dates.push(str);
                current.setDate(current.getDate() + 1);
            }
            dates.forEach(d => addDateField(d));
            document.getElementById('range-start').value = '';
            document.getElementById('range-end').value = '';
        });

        document.getElementById('vacation-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!currentUser) return await showAlert(t('error'), t('error'), '❌');
            const type = document.getElementById('vacation-type').value;
            const dateInputs = document.querySelectorAll('.vacation-date');
            const dates = [];
            dateInputs.forEach(inp => { if (inp.value) dates.push(inp.value); });
            if (dates.length === 0) return await showAlert(t('add_at_least_one'), t('alert'), '⚠️');

            for (const d of dates) {
                if (requests.some(r => r.username === currentUser && r.status === 'pending' && r.dates.includes(d)))
                    return await showAlert(t('date_conflict', { date: d }), t('alert'), '⚠️');
                if (vacations.some(v => v.username === currentUser && v.date === d))
                    return await showAlert(t('date_conflict', { date: d }), t('alert'), '⚠️');
            }

            const u = users[currentUser];
            const alloc = getAllocatedDays(u.birthdate);
            const grouped = {};
            dates.forEach(d => {
                const fy = getFiscalYear(d);
                (grouped[fy] = grouped[fy] || []).push(d);
            });
            for (const fy in grouped) {
                const countToAdd = grouped[fy].length;
                const vacInYear = vacations.filter(v => v.username === currentUser && getFiscalYear(v.date) === Number(fy))
                    .concat(
                        requests.filter(r => r.username === currentUser && r.status === 'pending')
                            .flatMap(r => r.dates.filter(d => getFiscalYear(d) === Number(fy)))
                            .map(d => ({ type, date: d }))
                    );
                const usedInYear = vacInYear.filter(v => v.type === type).length;
                if (type === 'اعتيادية' && usedInYear + countToAdd > alloc)
                    return await showAlert(t('balance_insufficient',
                        { type: t('regular'), year: getFiscalYearLabel(fy), remaining: alloc - usedInYear }), t('alert'), '⚠️');
                if (type === 'عارضة' && usedInYear + countToAdd > CASUAL_DAYS)
                    return await showAlert(t('balance_insufficient',
                        { type: t('casual'), year: getFiscalYearLabel(fy), remaining: CASUAL_DAYS - usedInYear }), t('alert'), '⚠️');
                if (type === 'مرضية' && usedInYear + countToAdd > SICK_DAYS)
                    return await showAlert(t('balance_insufficient',
                        { type: t('sick'), year: getFiscalYearLabel(fy), remaining: SICK_DAYS - usedInYear }), t('alert'), '⚠️');
            }

            pushState();
            const req = {
                id: generateId(), username: currentUser, type,
                dates: [...dates].sort(),
                status: isAdmin ? 'approved' : 'pending',
                submittedAt: new Date().toISOString(),
                reviewedAt: isAdmin ? new Date().toISOString() : null,
                reviewedBy: isAdmin ? currentUser : null,
                reviewNote: ''
            };
            requests.push(req);
            if (isAdmin) {
                req.dates.forEach(d => vacations.push({ username: currentUser, date: d, type }));
                logAction('approve_request', `(ذاتي) ${type} - ${dates.length} يوم`);
                showToast(t('self_approved'), 'success');
            } else {
                addNotification(ADMIN_USERNAME, 'new_request', {
                    username: users[currentUser].name || currentUser,
                    leaveType: type
                }, req.id);
                logAction('submit_request', `${type} - ${dates.length} يوم`);
                showToast(t('request_submitted'), 'success');
            }
            await saveData();
            document.getElementById('vacation-dates-container').innerHTML = '';
            addDateField();
            refreshUI();
        });

        document.getElementById('fiscal-year-filter').addEventListener('change', (e) => {
            selectedFiscalYear = e.target.value;
            vacationDisplayLimit = VACATION_PAGE_SIZE;
            refreshUI();
        });
        document.getElementById('reports-year-filter').addEventListener('change', (e) => {
            reportFiscalYear = e.target.value;
            updateCharts();
        });
        document.getElementById('reports-employee-filter').addEventListener('change', (e) => {
            reportEmployeeFilter = e.target.value;
            updateCharts();
        });
        document.getElementById('reports-employee-search').addEventListener('input', (e) => {
            reportEmployeeSearch = e.target.value.trim();
            updateCharts();
        });
        document.getElementById('reports-type-filter').addEventListener('change', (e) => {
            reportTypeFilter = e.target.value;
            updateCharts();
        });
        document.getElementById('vacation-employee-filter').addEventListener('change', (e) => {
            vacationEmployeeFilter = e.target.value;
            vacationDisplayLimit = VACATION_PAGE_SIZE;
            updateVacationTable();
        });
        document.getElementById('vacation-search').addEventListener('input', (e) => {
            vacationSearchFilter = e.target.value.trim();
            vacationDisplayLimit = VACATION_PAGE_SIZE;
            updateVacationTable();
        });
        document.getElementById('vacation-type-filter').addEventListener('change', (e) => {
            vacationTypeFilter = e.target.value;
            vacationDisplayLimit = VACATION_PAGE_SIZE;
            updateVacationTable();
        });
        document.getElementById('search-fiscal-year').addEventListener('change', (e) => {
            searchFiscalYear = e.target.value;
            if (document.getElementById('search-username').value.trim() !== '') performSearch();
        });
        document.getElementById('search-button').addEventListener('click', performSearch);

        document.getElementById('load-more-vacations').addEventListener('click', () => {
            vacationDisplayLimit += VACATION_PAGE_SIZE;
            updateVacationTable();
        });

        const permissionKind = document.getElementById('permission-kind');
        permissionKind.addEventListener('change', updatePermissionFormMode);
        updatePermissionFormMode();
        document.getElementById('add-mission-date').addEventListener('click', () => addMissionDateField());
        document.getElementById('add-mission-range').addEventListener('click', addMissionDateRange);
        addMissionDateField();

        document.getElementById('permission-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            let saved = false;
            if (permissionKind.value === 'mission') {
                const dates = [...document.querySelectorAll('#mission-dates-container .mission-date')]
                    .map(input => input.value).filter(Boolean);
                if (dates.length === 0) return await showAlert(t('add_at_least_one'), t('alert'), '⚠️');
                saved = await submitMissions(dates);
            } else {
                const dateStr = document.getElementById('permission-date').value;
                if (!dateStr) return await showAlert(t('select_dates'), t('alert'), '⚠️');
                saved = await submitPermission(document.getElementById('permission-session').value, dateStr);
            }
            if (!saved) return;
            document.getElementById('permission-form').reset();
            document.getElementById('mission-dates-container').innerHTML = '';
            addMissionDateField();
            updatePermissionFormMode();
        });

        document.getElementById('holiday-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = document.getElementById('holiday-name').value.trim();
            const dateStr = document.getElementById('holiday-date').value;
            const type = document.getElementById('holiday-kind').value;
            const reason = document.getElementById('holiday-reason').value.trim();
            if (!name || !dateStr) return;
            if (type === 'emergency' && !reason) {
                await showAlert(t('holiday_reason'), t('alert'), '⚠️');
                return;
            }
            const saved = editingHolidayDate
                ? await updateHoliday(editingHolidayDate, name, dateStr, type, reason)
                : await addHoliday(name, dateStr, type, reason);
            if (saved) resetHolidayForm();
        });
        document.getElementById('holiday-kind').addEventListener('change', updateHolidayFormMode);
        document.getElementById('holiday-cancel-edit').addEventListener('click', resetHolidayForm);
        const empHolidayFilter = document.getElementById('employee-holiday-type-filter');
        if (empHolidayFilter) empHolidayFilter.addEventListener('change', renderEmployeeHolidays);

        document.getElementById('audit-filter').addEventListener('input', (e) => {
            auditFilter = e.target.value;
            renderAuditLog();
        });
        document.getElementById('clear-audit').addEventListener('click', async () => {
            const ok = await showConfirm(t('confirm_clear_audit'), t('clear_log'), '⚠️');
            if (!ok) return;
            auditLog = [];
            logAction('clear_audit', 'تم مسح السجل');
            await saveData();
            renderAuditLog();
        });

        document.getElementById('summary-filter').addEventListener('input', (e) => {
            summaryFilter = e.target.value;
            renderAdminSummary();
        });
        document.getElementById('summary-employee-filter').addEventListener('change', (e) => {
            summaryEmployeeFilter = e.target.value;
            renderAdminSummary();
        });
        document.getElementById('summary-fiscal-year').addEventListener('change', (e) => {
            summaryFiscalYear = e.target.value;
            renderAdminSummary();
        });
        document.getElementById('admin-monthly-year').addEventListener('change', (e) => {
            adminMonthlyYear = e.target.value;
            renderAdminSummary();
        });
        document.getElementById('admin-monthly-month').addEventListener('change', (e) => {
            adminMonthlyMonth = e.target.value;
            renderAdminSummary();
        });

        const wn = document.getElementById('whatsapp-number');
        if (wn) {
            wn.value = whatsappNumber;
            document.getElementById('save-whatsapp').addEventListener('click', () => {
                whatsappNumber = wn.value.trim();
                localStorage.setItem('whatsappNumber', whatsappNumber);
                showToast(t('saved'), 'success');
            });
            document.getElementById('test-whatsapp').addEventListener('click', () => {
                const num = wn.value.trim();
                if (!num) return showAlert(t('no_whatsapp_number'), t('alert'), '⚠️');
                openWhatsApp(num, currentLang === 'ar'
                    ? '🧪 هذه رسالة اختبار من نظام إدارة الإجازات.'
                    : '🧪 Test message from Leave Management System.');
            });
        }

        document.getElementById('undo').addEventListener('click', async () => {
            if (undoStack.length === 0) return;
            redoStack.push({
                users: JSON.parse(JSON.stringify(users)),
                vacations: JSON.parse(JSON.stringify(vacations)),
                requests: JSON.parse(JSON.stringify(requests)),
                notifications: JSON.parse(JSON.stringify(notifications)),
                permissions: JSON.parse(JSON.stringify(permissions)),
                holidays: JSON.parse(JSON.stringify(holidays))
            });
            const prev = undoStack.pop();
            users = prev.users; vacations = prev.vacations;
            requests = prev.requests; notifications = prev.notifications || [];
            permissions = prev.permissions;
            holidays = prev.holidays;
            await saveData();
            if (currentUser && !users[currentUser]) { logout(); return; }
            refreshUI();
        });
        document.getElementById('redo').addEventListener('click', async () => {
            if (redoStack.length === 0) return;
            undoStack.push({
                users: JSON.parse(JSON.stringify(users)),
                vacations: JSON.parse(JSON.stringify(vacations)),
                requests: JSON.parse(JSON.stringify(requests)),
                notifications: JSON.parse(JSON.stringify(notifications)),
                permissions: JSON.parse(JSON.stringify(permissions)),
                holidays: JSON.parse(JSON.stringify(holidays))
            });
            const next = redoStack.pop();
            users = next.users; vacations = next.vacations;
            requests = next.requests; notifications = next.notifications || [];
            permissions = next.permissions;
            holidays = next.holidays;
            await saveData();
            if (currentUser && !users[currentUser]) { logout(); return; }
            refreshUI();
        });

        document.getElementById('save').addEventListener('click', async () => {
            await saveData();
            showToast(t('saved'), 'success');
        });

        document.getElementById('export-excel').addEventListener('click', () => {
            const data = [];
            for (const uname in users) {
                if (uname === ADMIN_USERNAME) continue;
                const u = users[uname];
                const uVac = vacations.filter(v => v.username === uname);
                const age = calculateAge(u.birthdate);
                const alloc = getAllocatedDays(u.birthdate);
                data.push({
                    'الاسم': u.name, 'العمر': age, 'رصيد اعتيادي': alloc,
                    'اعتيادي مستخدم': uVac.filter(v => v.type === 'اعتيادية').length,
                    'عارضة': uVac.filter(v => v.type === 'عارضة').length,
                    'مرضية': uVac.filter(v => v.type === 'مرضية').length,
                    'أخرى': uVac.filter(v => !['اعتيادية','عارضة','مرضية'].includes(v.type)).length
                });
            }
            const ws = XLSX.utils.json_to_sheet(data);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "ملخص");
            XLSX.writeFile(wb, "VacationReport.xlsx");
            logAction('export_data', 'تصدير Excel');
        });

        document.getElementById('export-pdf').addEventListener('click', () => {
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF();
            const filtered = filterVacationsByYear(selectedFiscalYear).filter(v => v.username === currentUser);
            const rows = filtered.map(v => [v.date, v.type]);
            doc.autoTable({
                head: [[t('date'), t('type')]],
                body: rows, startY: 20, styles: { halign: 'right' }
            });
            doc.save(`${currentUser}_vacations.pdf`);
            logAction('export_data', 'تصدير PDF');
        });

        document.getElementById('save-as').addEventListener('click', () => {
            const blob = new Blob([JSON.stringify({ users, vacations, requests, notifications, permissions, holidays, customShortcuts })],
                                  { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'backup.json';
            a.click();
            logAction('export_data', 'تصدير JSON');
        });

        document.getElementById('import').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const text = await file.text();
                const data = JSON.parse(text);
                pushState();
                users = data.users || {};
                vacations = data.vacations || [];
                requests = data.requests || [];
                notifications = data.notifications || [];
                permissions = data.permissions || [];
                holidays = data.holidays || [];
                if (data.customShortcuts) {
                    customShortcuts = data.customShortcuts;
                    await saveCustomShortcuts();
                    renderShortcutsEditor();
                }
                logAction('import_data', 'استيراد البيانات الكاملة');
                await saveData();
                showToast(t('imported'), 'success');
                refreshUI();
            } catch { await showAlert(t('invalid_file'), t('error'), '❌'); }
            e.target.value = '';
        });

        document.getElementById('print-report').addEventListener('click', () => printSection('reports'));
        document.getElementById('print-summary').addEventListener('click', () => printSection('admin-reports'));
        window.addEventListener('afterprint', () => { delete document.body.dataset.printTarget; });
    }

    function printSection(sectionName) {
        document.body.dataset.printTarget = sectionName;
        window.print();
    }

    // ====================== بدء التشغيل ======================
    async function init() {
        await storage.init();

        users = await storage.getItem('users') || {};
        vacations = await storage.getItem('vacations') || [];
        requests = await storage.getItem('requests') || [];
        notifications = await storage.getItem('notifications') || [];
        permissions = await storage.getItem('permissions') || [];
        const storedHolidays = await storage.getItem('holidays');
        holidays = storedHolidays || DEFAULT_HOLIDAYS;
        if (!storedHolidays) await storage.setItem('holidays', holidays);
        auditLog = await storage.getItem('auditLog') || [];

        if (!users[ADMIN_USERNAME]) {
            users[ADMIN_USERNAME] = {
                name: ADMIN_USERNAME, birthdate: '1990-01-01',
                password: ADMIN_PASSWORD, whatsapp: ''
            };
            await storage.setItem('users', users);
        }

        saturdayOff = localStorage.getItem('saturdayOff') !== '0';
        document.getElementById('saturday-toggle').checked = saturdayOff;

        darkMode = localStorage.getItem('darkMode') === '1';
        applyDarkMode(darkMode);

        hijriEnabled = localStorage.getItem('hijriEnabled') === '1';
        const ht = document.getElementById('hijri-toggle');
        if (ht) ht.checked = hijriEnabled;

        notificationSoundEnabled = localStorage.getItem('notificationSoundEnabled') !== '0';
        updateNotificationSoundControls();

        whatsappNumber = localStorage.getItem('whatsappNumber') || '';

        await loadCustomShortcuts();
        await initI18n();

        setupEventListeners();
        initNavigation();
        initSubTabs();
        initKeyboardShortcuts();
        renderShortcutsEditor();
        initSession();
        initAutoBackup();

        const loggedUser = sessionStorage.getItem('loggedUser');
        if (loggedUser && users[loggedUser]) {
            currentUser = loggedUser;
            isAdmin = (loggedUser === ADMIN_USERNAME);
            loginSection.style.display = 'none';
            appContent.style.display = 'block';
            document.body.classList.toggle('is-admin', isAdmin);
            reinitAllFlatpickr();
            await refreshUI();
            syncKnownUnreadNotifications();

            if (sessionTimeoutEnabled) startSessionMonitoring();
            if (autoBackupEnabled) { scheduleAutoBackup(); checkAndRunDueBackup(); }
            updateBackupStatus();

            if (isAdmin || !restoreNavState()) {
                navigateTo(isAdmin ? 'admin-dashboard' : 'user-panel');
            }
        } else {
            loginSection.style.display = 'block';
            appContent.style.display = 'none';
        }

        // PWA
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('sw.js').catch(() => {});
        }
    }

    init();
});