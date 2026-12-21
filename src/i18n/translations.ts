/**
 * Hệ thống song ngữ VI / EN cho Celestia Lab v5.1.
 * Tự động lưu lựa chọn người dùng vào localStorage ('celestia_lab_locale_v1').
 */

export type Locale = 'vi' | 'en';

const LOCALE_STORAGE_KEY = 'celestia_lab_locale_v1';

export function loadSavedLocale(): Locale {
  try {
    if (typeof localStorage === 'undefined') return 'vi';
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    return raw === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

export function saveLocale(locale: Locale): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Bỏ qua nếu trình duyệt chặn storage
  }
}

export const TRANSLATIONS_VI = {
  // Brand & Top Bar
  'app.subtitle': '3D Astrophysics Sandbox • v5.1',
  'app.srHelp':
    'Khung mô phỏng N-Body 3D. Nhấn chuột trái vào bất kỳ thiên thể nào để mở Body Inspector, dùng bảng điều khiển bên phải để chọn kịch bản mẫu, hoặc bấm phím ? để xem danh sách phím tắt.',
  'app.viewportAria': 'Không gian mô phỏng quỹ đạo 3D tương tác',
  'app.exitZen': 'Hiện giao diện (H)',
  'app.exitZenAria': 'Thoát chế độ rạp chiếu (Phím H)',
  'metric.regionAria': 'Thông số đo lường mô phỏng',
  'metric.quickAria': 'Thông số nhanh',
  'metric.time': 'Thời gian mô phỏng',
  'metric.bodies': 'Thiên thể',
  'metric.energy': 'Tổng năng lượng',
  'metric.engine': 'Động cơ vật lý',
  'metric.fps': 'FPS',
  'top.modeExplorer': 'Khám phá',
  'top.modePro': 'Pro Lab',
  'top.modeAria': 'Chuyển đổi giữa chế độ Khám phá đơn giản và Phòng thí nghiệm Pro Lab',
  'top.modeTitle': 'Chuyển chế độ Explorer / Pro Lab',
  'top.langAria': 'Chuyển đổi ngôn ngữ Tiếng Việt / English',
  'top.langTitle': 'Đổi ngôn ngữ (VI / EN)',
  'top.cmdTitle': 'Bảng lệnh nhanh (Ctrl+K)',
  'top.cmdAria': 'Mở bảng lệnh nhanh Command Palette (Ctrl+K)',
  'top.missionsTitle': 'Học viện Thí Nghiệm (Phím L)',
  'top.missionsAria': 'Mở học viện thí nghiệm thiên văn (Phím L)',
  'top.autoOrbitTitle': 'Tự xoay camera điện ảnh (Phím O)',
  'top.autoOrbitAria': 'Bật/tắt tự xoay camera điện ảnh (Phím O)',
  'top.zenTitle': 'Chế độ Zen / Ẩn toàn bộ HUD (Phím H)',
  'top.zenAria': 'Chế độ rạp chiếu Zen ẩn toàn bộ giao diện (Phím H)',
  'top.snapshotTitle': 'Chụp ảnh PNG sạch (ẩn HUD)',
  'top.snapshotAria': 'Chụp ảnh khung hình 3D dạng PNG',
  'top.recordTitle': 'Quay video WebM/MP4 60fps (+ âm thanh 3D)',
  'top.recordAria': 'Quay video WebM/MP4 60fps kèm âm thanh 3D từ khung hình 3D',
  'top.audioLabel': 'Âm thanh',
  'top.audioTitle': 'Âm thanh 3D Doppler & Va chạm (Phím M)',
  'top.audioAria': 'Bật hoặc tắt âm thanh không gian',
  'top.shareLabel': 'Chia sẻ',
  'top.shareTitle': 'Sao chép đường dẫn chia sẻ hệ hành tinh (tối đa 40 vật)',
  'top.shareAria': 'Sao chép đường dẫn chia sẻ hệ hành tinh',
  'top.helpTitle': 'Hướng dẫn nhanh & Phím tắt (Phím ?)',
  'top.helpAria': 'Hướng dẫn & phím tắt',
  'top.sidebarAria': 'Ẩn/hiện bảng điều khiển',

  // Explorer banner
  'mode.explorerBadge': 'Chế độ Khám phá',
  'mode.explorerDesc': 'Đang ẩn các công cụ vật lý chuyên sâu để giao diện thoáng gọn.',
  'mode.upgradeBtn': 'Mở Pro Lab',
  'mode.switchedToPro': 'Đã bật Pro Lab — mở đầy đủ GR 1PN, LIGO 2.5PN, Hohmann Δv & Telemetry!',
  'mode.switchedToExplorer': 'Đã chuyển sang chế độ Khám phá tối giản.',

  // Missions Card
  'mission.sectionTitle': 'Học viện Thiên văn (5 Lab)',
  'mission.cardAria': 'Nhiệm vụ phòng thí nghiệm thiên văn',
  'mission.tabsAria': 'Chọn nhiệm vụ',
  'mission.resetTitle': 'Đặt lại tiến độ Học viện',
  'mission.resetAria': 'Đặt lại toàn bộ tiến độ nhiệm vụ',
  'mission.closeAria': 'Đóng bảng nhiệm vụ',
  'mission.closeTitle': 'Đóng (L)',
  'mission.progressAria': 'Tiến độ hoàn thành nhiệm vụ',
  'mission.loadPreset': 'Nạp kịch bản gợi ý cho thí nghiệm này',
  'mission.badgeDone': 'Hoàn thành ✓',
  'mission.medalGold': 'Vàng',
  'mission.medalSilver': 'Bạc',
  'mission.medalBronze': 'Đồng',
  'mission.resetDoneToast': 'Đã đặt lại toàn bộ tiến độ & huy chương Học viện.',
  'mission.completedToast': 'Hoàn thành Lab: {title} ({medal})!',
  'mission.autoProToast': 'Đã tự bật Pro Lab để hiển thị đầy đủ công cụ cho nhiệm vụ này.',

  // Body Inspector
  'insp.aria': 'Trình kiểm tra & điều khiển thiên thể',
  'insp.closeAria': 'Đóng Body Inspector',
  'insp.closeTitle': 'Đóng (Esc)',
  'insp.keplerAria': 'Thông số quỹ đạo Keplerian',
  'insp.around': 'Quanh: {name}',
  'insp.nameSr': 'Tên thiên thể',
  'insp.namePlaceholder': 'Tên thiên thể',
  'insp.colorSr': 'Màu sắc',
  'insp.colorTitle': 'Đổi màu thiên thể',
  'insp.mass': 'Khối lượng',
  'insp.radius': 'Bán kính',
  'insp.brake': '×0.75 Phanh',
  'insp.brakeTitle': 'Giảm 25% vận tốc',
  'insp.circular': 'Quỹ đạo tròn',
  'insp.circularTitle': 'Tự động tính vận tốc quỹ đạo tròn quanh thiên thể hút chi phối',
  'insp.boost': '×1.25 Tăng',
  'insp.boostTitle': 'Tăng 25% vận tốc',
  'insp.hohmannTitle': 'Chuyển Quỹ Đạo Hohmann (Δv)',
  'insp.hohmannAria': 'Hoạch định chuyển quỹ đạo Hohmann',
  'insp.hohmannTargetSr': 'Mục tiêu quỹ đạo',
  'insp.hohmannEmpty': 'Chọn mục tiêu để tính Δv₁, Δv₂ & thời gian bay.',
  'insp.hohmannNeedTarget': 'Cần ít nhất 1 thiên thể khác quay quanh cùng sao chủ để tính Hohmann.',
  'insp.hohmannPreview': 'Xem trước 3D',
  'insp.hohmannHidePreview': 'Ẩn dự đoán',
  'insp.hohmannBurn': 'Đốt Δv₁',
  'insp.follow': 'Bám camera',
  'insp.unfollow': 'Đang bám',
  'insp.supernova': 'Siêu tân tinh',
  'insp.supernovaTitle': 'Nổ thành các mảnh tàn dư bảo toàn tuyệt đối khối lượng & động lượng',
  'insp.collapse': 'Sụp Hố đen',
  'insp.collapseTitle': 'Nén sụp đổ thành Hố đen tại chỗ',
  'insp.delete': 'Xóa',
  'insp.deleteAria': 'Xóa thiên thể',
  'insp.circularOk': 'Đã đưa {name} vào quỹ đạo tròn!',
  'insp.circularFail': 'Chưa tìm thấy thiên thể hút chi phối phù hợp.',
  'insp.hohmannBurnToast': 'Đã đốt Δv₁ = {dv} cho {name}!',
  'insp.hohmannNoBurn': 'Không có dữ liệu đốt Δv hợp lệ.',
  'insp.supernovaToast': 'Đã kích hoạt Siêu tân tinh (bảo toàn P & M)!',
  'insp.collapseToast': 'Đã nén {name} sụp đổ thành Hố đen!',
  'insp.deletedToast': 'Đã xóa thiên thể {name}.',

  // Sidebar
  'side.aria': 'Bảng điều khiển mô phỏng',
  'side.presets': 'Kịch bản mẫu (Presets)',
  'side.controls': 'Điều khiển thời gian & Vật lý',
  'side.play': 'Chạy',
  'side.pause': 'Dừng',
  'side.reverse': 'Tua ngược',
  'side.reverseActive': 'Đang tua',
  'side.reverseTitle': 'Tua ngược thời gian để kiểm chứng tính thuận nghịch Symplectic (Phím T)',
  'side.reset': 'Đặt lại',
  'side.undo': 'Hoàn tác',
  'side.undoTitle': 'Hoàn tác trạng thái trước (Ctrl+Z)',
  'side.redo': 'Làm lại',
  'side.redoTitle': 'Làm lại trạng thái vừa hoàn tác (Ctrl+Y)',
  'side.speed': 'Tốc độ thời gian',
  'side.gravity': 'Hằng số hấp dẫn (G)',
  'side.scheme': 'Bộ tích phân Symplectic',
  'side.schemeVerlet': 'Verlet Bậc 2',
  'side.schemeYoshida': 'Yoshida Bậc 4',
  'side.integrator': 'Thuật toán lực hấp dẫn',
  'side.intAuto': 'Tự động',
  'side.intDirect': 'Direct',
  'side.intBh': 'Barnes-Hut',
  'side.theta': 'Góc mở Barnes-Hut (θ)',
  'side.chkTrails': 'Quỹ đạo (Trails)',
  'side.chkCollisions': 'Va chạm gộp khối',
  'side.chkRelativity': 'Tương đối rộng GR',
  'side.chkGw': 'Sóng hấp dẫn 2.5PN',
  'side.chkTidal': 'Xé thủy triều Roche',
  'side.chkHabitable': 'Vùng sự sống HZ',
  'side.chkSynodic': 'L1–L5 / Hill / Roche',
  'side.chkCoRotating': 'Camera Đồng Quay',
  'side.chkVectors': 'Vector 3D (V / F)',
  'side.chkAsteroidBelt': 'Vành đai Tiểu hành tinh',
  'side.chkShaders': 'Shaders GLSL',
  'side.chkPredict': 'Dự đoán 80 bước',
  'side.chkGravityWell': 'Lưới không-thời gian',
  'side.chkOctree': 'Khung Octree 3D',
  'side.quality': 'Chất lượng đồ họa (GPU)',
  'side.telemetry': 'Telemetry Studio (Live)',
  'side.exportCsv': 'Xuất CSV',
  'side.exportCsvTitle': 'Tải bảng dữ liệu đo đạc dạng CSV',
  'side.chartEnergy': 'Năng lượng',
  'side.chartGw': 'Sóng GW',
  'side.chartPhase': 'Phase-Space',
  'side.chartAria':
    'Biểu đồ trực quan năng lượng, sóng hấp dẫn LIGO và không gian pha quỹ đạo theo thời gian',
  'side.diagDrift': 'Trôi ΔE',
  'side.diagVirial': 'Virial 2K/|U|',
  'side.diagGw': 'GW |h| / GPU',
  'side.audioTitle': 'Âm thanh 3D & LIGO Chirp',
  'side.audioHint':
    'Doppler hướng tâm, tổng hợp LIGO Chirp khi Hố đen sáp nhập & ghép thẳng âm thanh 3D vào Video quay.',
  'side.volume': 'Âm lượng tổng',
  'side.resonance': 'Hòa âm Quỹ đạo (Music of the Spheres)',
  'side.spawnTitle': 'Tạo thiên thể mới (H-R Templates)',
  'side.spawnHint':
    'Chọn mẫu thiên thể hoặc tùy chỉnh, rồi kéo thả kiểu ná cao su để xem dự đoán 80 bước trước khi phóng.',
  'side.hrRocky': 'Đá (Terra)',
  'side.hrComet': 'Sao chổi',
  'side.hrGas': 'Khí (Jove)',
  'side.hrRedDwarf': 'Lùn đỏ M',
  'side.hrBlueGiant': 'Sao xanh O',
  'side.hrBlackhole': 'Hố đen',
  'side.kindPlanet': 'Hành tinh',
  'side.kindStar': 'Ngôi sao',
  'side.kindBlackhole': 'Hố đen',
  'side.spawnOn': 'Bật chế độ phóng {kind}',
  'side.spawnOff': 'Đang bật phóng (Esc thoát)',
  'side.spawnMass': 'Khối lượng',
  'side.spawnRadius': 'Bán kính',
  'side.spawnColor': 'Màu sắc / Phổ nhiệt',
  'side.storageTitle': 'Lưu trữ, Bookmarks & Studio',
  'side.storageHint':
    'Lưu mốc Scene Bookmarks so sánh A/B tức thì, xuất/nhập .celestia.json v5 hoặc quay Video WebM/MP4 60fps có âm thanh 3D.',
  'side.bmPlaceholder': 'Tên mốc (vd: Trước va chạm)...',
  'side.bmSave': 'Lưu mốc',
  'side.bmSaveTitle': 'Lưu trạng thái hiện tại vào Bookmarks',
  'side.exportJson': 'Xuất JSON',
  'side.importJson': 'Nhập JSON',
  'side.recordVideo': 'Quay Video',
  'side.stopVideo': 'Dừng quay',
  'side.snapshotPng': 'Chụp PNG',
  'side.autoOrbit': 'Tự xoay',
  'side.zenMode': 'Chế độ Zen',
  'side.cmdBtn': 'Lệnh (Ctrl+K)',
  'side.helpBtn': 'Phím tắt (?)',
  'side.bodiesTitle': 'Danh sách thiên thể',
  'side.clearFollow': 'Bỏ bám theo',
  'side.bodiesNote': 'Đang hiển thị top {shown}/{total} thiên thể nặng nhất.',
  'side.bodiesEmpty': 'Chưa có thiên thể nào trong hệ.',

  // Footer hints
  'hint.aria': 'Phím tắt',
  'hint.cmd': 'Lệnh nhanh',
  'hint.undo': 'Hoàn tác',
  'hint.play': 'Chạy/Dừng',
  'hint.reverse': 'Tua ngược',
  'hint.spawn': 'Phóng',
  'hint.missions': 'Học viện',
  'hint.help': 'Phím tắt',

  // Command Palette
  'cmd.title': 'Bảng lệnh nhanh Command Palette',
  'cmd.placeholder': 'Tìm kịch bản, thiên thể, lệnh vật lý hoặc bookmark...',
  'cmd.listAria': 'Kết quả lệnh nhanh',
  'cmd.empty': 'Không tìm thấy lệnh hoặc thiên thể phù hợp.',
  'cmd.catPreset': 'Kịch bản',
  'cmd.catBookmark': 'Bookmark',
  'cmd.catBody': 'Thiên thể',
  'cmd.catControl': 'Điều khiển',
  'cmd.catHistory': 'Lịch sử',
  'cmd.catPhysics': 'Vật lý',
  'cmd.catDisplay': 'Hiển thị',
  'cmd.catCamera': 'Camera',
  'cmd.catGraphics': 'Đồ họa',
  'cmd.catStudio': 'Studio',
  'cmd.catSystem': 'Hệ thống',

  // Help Modal
  'help.title': 'Hướng dẫn nhanh & Phím tắt v5.1',
  'help.closeAria': 'Đóng hộp thoại',
  'help.replayTour': 'Xem lại Tour 3 bước',
  'help.step1Html':
    '<strong>Thử kịch bản Sáp Nhập Hố Đen Đôi (LIGO)</strong>: bật <em>Pro Lab</em>, <em>Sóng hấp dẫn 2.5PN</em>, <em>Lưới không-thời gian</em> &amp; <em>Âm thanh 3D</em> để thấy gợn sóng tứ cực lan tỏa và nghe tiếng <em>LIGO Chirp</em>.',
  'help.step2Html':
    '<strong>Click 3D mở Body Inspector &amp; Chuyển Quỹ Đạo Hohmann</strong>: xem 6 tham số Keplerian (a, e, i, T, PE/AP, Hill Sphere), xem trước đường chuyển tiếp 3D và bấm <em>Đốt Δv₁</em> thực chiến.',
  'help.step3Html':
    '<strong>Bật L1–L5 / Hill / Roche &amp; Camera Đồng Quay</strong> ở kịch bản Lagrange L4/L5; dùng <kbd>Ctrl+K</kbd> mở Command Palette, <kbd>Ctrl+Z</kbd> hoàn tác và nút <em>VI / EN</em> để đổi ngôn ngữ.',
  'help.scCmd': 'Bảng lệnh nhanh (Command Palette)',
  'help.scUndo': 'Hoàn tác / Làm lại',
  'help.scPlay': 'Chạy / Tạm dừng',
  'help.scReverse': 'Tua ngược thời gian',
  'help.scSpawn': 'Chế độ phóng hành tinh',
  'help.scVectors': 'Bật/tắt Vector 3D (V/F)',
  'help.scGr': 'Tương đối rộng GR 1PN',
  'help.scMissions': 'Học viện 5 Nhiệm vụ Lab',
  'help.scZen': 'Chế độ Zen (ẩn HUD)',
  'help.scAudio': 'Âm thanh 3D & LIGO Chirp',
  'help.scAutoOrbit': 'Tự xoay camera',
  'help.scCamera': 'Đặt lại góc nhìn camera',
  'help.scReset': 'Đặt lại kịch bản / hệ hiện tại',
  'help.scHelp': 'Mở hướng dẫn & phím tắt',
  'help.scEsc': 'Đóng Inspector / Hộp thoại',
  'side.schemeGroupAria': 'Chọn bộ tích phân Symplectic',
  'side.integratorGroupAria': 'Chọn thuật toán vật lý',
  'side.qualityGroupAria': 'Chọn mức chất lượng đồ họa',
  'side.chartGroupAria': 'Chế độ biểu đồ đo đạc',
  'side.hrGroupAria': 'Mẫu thiên thể nhanh theo biểu đồ H-R',
  'side.kindGroupAria': 'Loại thiên thể tạo mới',
  'side.bmNameSr': 'Tên mốc lưu (Bookmark)',
  'side.bmListAria': 'Danh sách Scene Bookmarks',
  'body.badgeBh': 'Hố đen',
  'body.badgeStar': 'Sao',
  'body.followTitle': 'Bám camera theo thiên thể',
  'body.followAria': 'Bám theo {name}',
  'body.deleteTitle': 'Xóa thiên thể',
  'body.deleteAria': 'Xóa {name}',
  'mobile.bodiesUnit': 'vật',

  // Onboarding Tour (3 bước)
  'tour.aria': 'Hướng dẫn nhanh 3 bước',
  'tour.stepCounter': 'Bước {cur}/{total}',
  'tour.skip': 'Bỏ qua',
  'tour.back': 'Quay lại',
  'tour.next': 'Tiếp theo',
  'tour.finish': 'Bắt đầu khám phá',
  'tour.step1Title': 'Khám phá không gian 3D',
  'tour.step1Body':
    'Kéo chuột để xoay góc nhìn, cuộn để phóng to/thu nhỏ. Nhấn trực tiếp vào bất kỳ thiên thể nào để mở Body Inspector và bám camera.',
  'tour.step2Title': 'Chọn kịch bản & phóng thiên thể',
  'tour.step2Body':
    'Chọn nhanh 9 kịch bản thiên văn (Hệ Mặt Trời, Hố đen Gargantua, Sáp nhập LIGO...). Bấm phím S để kéo ná phóng thêm hành tinh hoặc sao.',
  'tour.step3Title': 'Mở Pro Lab & đổi ngôn ngữ VI/EN',
  'tour.step3Body':
    'Chế độ Khám phá giữ màn hình thoáng gọn. Bấm nút Pro Lab bất cứ lúc nào để mở GR 1PN, Sóng hấp dẫn 2.5PN, Hohmann Δv, Telemetry & Ctrl+K.',

  // Common dynamic toasts & labels
  'toast.audioOn': 'Đã bật âm thanh không gian 3D.',
  'toast.audioOff': 'Đã tắt âm thanh.',
  'toast.undoEmpty': 'Chưa có thao tác nào để hoàn tác.',
  'toast.redoEmpty': 'Chưa có trạng thái để làm lại.',
  'toast.undone': 'Đã hoàn tác',
  'toast.redone': 'Đã làm lại',
  'toast.csvEmpty': 'Chưa đủ dữ liệu đo đạc để xuất CSV.',
  'toast.csvDone': 'Đã xuất bảng Telemetry CSV ({count} mẫu)!',
  'toast.snapshotFail': 'Không thể chụp khung hình WebGL trên trình duyệt này.',
  'toast.snapshotLost': 'Không thể chụp ảnh khi kết nối WebGL đang gián đoạn.',
  'toast.snapshotDone': 'Đã xuất ảnh chụp 3D sạch dạng PNG!',
  'toast.exportLoading': 'Đang nạp hệ thiên thể mới, vui lòng thử lại sau giây lát...',
  'toast.exportEmpty': 'Hệ hiện đang trống, chưa có thiên thể để xuất JSON.',
  'toast.exportDone': 'Đã xuất file JSON v5 ({count} thiên thể)!',
  'toast.importInvalid': 'File không hợp lệ hoặc sai định dạng .celestia.json.',
  'toast.importError': 'Không thể đọc file JSON đã chọn.',
  'toast.importDone': 'Đã nhập "{label}" ({count} thiên thể)!',
  'toast.bmEmpty': 'Hệ đang trống, chưa thể lưu Bookmark.',
  'toast.bmTooLarge': 'Hệ > 400 vật: hãy dùng "Xuất JSON" thay cho Bookmark trình duyệt.',
  'toast.bmFail': 'Không thể lưu Bookmark (bộ nhớ trình duyệt bị giới hạn).',
  'toast.bmSaved': 'Đã lưu mốc Bookmark: "{name}"!',
  'toast.bmLoaded': 'Đã nạp mốc Bookmark: {name}',
  'toast.bmDeleted': 'Đã xóa mốc Bookmark.',
  'toast.shareEmpty': 'Cần ít nhất 1 thiên thể để tạo đường dẫn chia sẻ.',
  'toast.shareCopied': 'Đã sao chép đường dẫn chia sẻ!',
  'toast.shareTruncated': 'Đã sao chép link (tối đa 40 thiên thể lớn nhất).',
  'toast.langSwitched': 'Đã chuyển sang Tiếng Việt.',
  'toast.resetImported': 'Đã đặt lại hệ đã nhập: {label}',
  'toast.webglLost': 'Kết nối WebGL tạm gián đoạn — đang chờ khôi phục...',
  'toast.webglRestored': 'Đã khôi phục kết nối đồ họa WebGL!',
  'toast.orbitPreview': 'Quỹ đạo dự đoán (80 bước)',
  'toast.orbitCollision': 'Cảnh báo va chạm sau {steps} bước',
  'toast.orbitEscape': 'Quỹ đạo thoát ly (Hyperbolic)',
  'toast.orbitPredOff': 'Đang kéo phóng (Dự đoán đang tắt)',
  'toast.orbitPredCollision': 'Nguy cơ va chạm: {name}',
  'toast.orbitPredRoche': 'Cảnh báo Roche TDE gần {name}!',
  'toast.orbitPredEscape': 'Quỹ đạo thoát ly (Escape • 80 bước)',
  'toast.orbitPredBound': 'Quỹ đạo bị bắt giữ (Bound • 80 bước)',
  'toast.reverseOn': 'Đang tua ngược thời gian (dt < 0) — bảo toàn thuận nghịch Symplectic!',
  'toast.reverseOff': 'Đã quay lại chiều thời gian thuận.',
  'toast.autoOrbitOn': 'Đã bật tự xoay camera điện ảnh.',
  'toast.autoOrbitOff': 'Đã tắt tự xoay camera.',
  'toast.zenOn': 'Chế độ Zen (Rạp chiếu) — bấm phím H để hiện lại giao diện.',
  'toast.recSaved': 'Đã lưu video {ext} ({sec}s, 60fps)!',
  'toast.recStartedAudio': 'Đang quay video 60fps kèm âm thanh không gian 3D...',
  'toast.recStartedSilent': 'Đang quay video 60fps sạch từ khung hình 3D...',
  'toast.spawned': 'Đã phóng {name} (m={mass}, v={speed})',
  'toast.tdeEvent': 'Xé toạc Thủy triều (TDE)! Thiên thể đã vượt Giới hạn Roche.',
  'toast.mergerEvent': 'Sáp nhập Hố đen (LIGO Merger Chirp)! Sóng hấp dẫn lan tỏa khắp lưới không-thời gian!',
  'toast.engineError': 'Cảnh báo động cơ vật lý: {msg}',
  'toast.shareTruncatedFull': 'Đã sao chép URL ({encoded}/{total} vật nặng nhất). Dùng "Xuất JSON" để lưu đủ 100%!',
  'toast.shareCopiedFull': 'Đã sao chép URL chia sẻ hệ hành tinh (đủ thông số v2)!',
  'toast.shareUpdatedUrl': 'Đã cập nhật URL trên thanh địa chỉ để bạn sao chép.',
  'toast.shareUseJson': 'Hệ có > 40 vật: hãy dùng "Xuất JSON" ở bảng điều khiển để chia sẻ đầy đủ.',
  'toast.qualitySwitched': 'Đã chuyển chất lượng đồ họa sang {tier}.',
  'toast.relativityOn': 'Đã bật Thuyết Tương Đối Rộng 1PN (tiến động cận điểm Einstein & ISCO thực).',
  'toast.relativityOff': 'Đã chuyển về hấp dẫn Newton thuần túy.',
  'toast.gwOn': 'Đã bật Sóng Hấp Dẫn 2.5PN — Hố đen đôi sẽ xoắn ốc phát sóng tứ cực và chirp LIGO!',
  'toast.gwOff': 'Đã tắt bức xạ sóng hấp dẫn 2.5PN.',
  'toast.tidalOn': 'Đã bật Giới hạn Roche — hành tinh tiến sát Hố đen sẽ bị xé toạc thủy triều (TDE)!',
  'toast.tidalOff': 'Đã tắt chế độ Xé toạc Thủy triều.',
  'toast.hzOn': 'Đã bật lớp hiển thị Vùng Sự Sống (Goldilocks Zone & Frost Line).',
  'toast.hzOff': 'Đã ẩn Vùng Sự Sống.',
  'toast.synodicOn': 'Đã bật 5 điểm Lagrange L1–L5, Hill Sphere (xanh) & vỏ Roche Limit (đỏ).',
  'toast.synodicOff': 'Đã ẩn lớp Lagrange L1–L5 & Roche.',
  'toast.corotatingOn': 'Đã bật Camera Hệ Đồng Quay (Co-Rotating Frame) — dễ thấy quỹ đạo L4/L5!',
  'toast.corotatingOff': 'Đã quay lại hệ quy chiếu quán tính.',
  'toast.beltOn': 'Đã bật Vành đai Tiểu hành tinh 3D GPU-Instanced (0% chi phí CPU).',
  'toast.beltOff': 'Đã ẩn Vành đai Tiểu hành tinh 3D.',
  'toast.resonanceOn': 'Đã bật Hòa âm Quỹ đạo — phát chuông ngũ cung mỗi khi hành tinh qua cận điểm.',
  'toast.resonanceOff': 'Đã tắt Hòa âm Quỹ đạo.',
  'toast.vectorsOn': 'Đã bật mũi tên 3D: Vận tốc (Cyan) & Gia tốc hấp dẫn (Cam).',
  'toast.vectorsOff': 'Đã tắt hiển thị Vector 3D.',
  'toast.shadersOn': 'Đã bật 17 Custom GLSL Shaders (Plasma, Coronal Loops, GW Ripples, Eclipses, Belt).',
  'toast.shadersOff': 'Đã chuyển về vật liệu chuẩn (Standard Material).',
  'toast.octreeOn': 'Đã bật khung dây Barnes-Hut Octree 3D (duyệt BFS toàn hệ).',
  'toast.octreeOff': 'Đã tắt khung dây Barnes-Hut Octree 3D.',
  'toast.sharedSystemLoaded': 'Đã tải hệ hành tinh từ đường dẫn chia sẻ!',
  'toast.sharedSystemLabel': 'Hệ chia sẻ từ URL',
  'toast.currentState': 'Trạng thái hiện tại',
  'toast.deleteBodyAction': 'Xóa thiên thể',
  'toast.spawnBodyAction': 'Phóng thiên thể mới',
  'toast.beforeImport': 'Trước khi nhập "{label}"',
  'toast.bmLoadBtn': 'Nạp',
  'toast.bmDelBtn': 'Xóa'
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS_VI;

export const TRANSLATIONS_EN: Record<TranslationKey, string> = {
  // Brand & Top Bar
  'app.subtitle': '3D Astrophysics Sandbox • v5.1',
  'app.srHelp':
    'Interactive 3D N-Body viewport. Click any body to open the Body Inspector, use the right panel to choose presets, or press ? for keyboard shortcuts.',
  'app.viewportAria': 'Interactive 3D orbital simulation viewport',
  'app.exitZen': 'Show HUD (H)',
  'app.exitZenAria': 'Exit cinema Zen mode (Key H)',
  'metric.regionAria': 'Simulation telemetry metrics',
  'metric.quickAria': 'Quick telemetry',
  'metric.time': 'Simulation time',
  'metric.bodies': 'Bodies',
  'metric.energy': 'Total energy',
  'metric.engine': 'Physics engine',
  'metric.fps': 'FPS',
  'top.modeExplorer': 'Explorer',
  'top.modePro': 'Pro Lab',
  'top.modeAria': 'Switch between simple Explorer mode and full Pro Lab mode',
  'top.modeTitle': 'Toggle Explorer / Pro Lab mode',
  'top.langAria': 'Switch language between Vietnamese and English',
  'top.langTitle': 'Switch language (VI / EN)',
  'top.cmdTitle': 'Command Palette (Ctrl+K)',
  'top.cmdAria': 'Open Command Palette (Ctrl+K)',
  'top.missionsTitle': 'Lab Academy (Key L)',
  'top.missionsAria': 'Open astrophysics lab academy (Key L)',
  'top.autoOrbitTitle': 'Toggle cinematic auto-orbit (Key O)',
  'top.autoOrbitAria': 'Toggle cinematic camera auto-orbit (Key O)',
  'top.zenTitle': 'Zen mode / hide HUD (Key H)',
  'top.zenAria': 'Hide all HUD overlays in Zen cinema mode (Key H)',
  'top.snapshotTitle': 'Capture clean PNG (HUD hidden)',
  'top.snapshotAria': 'Capture 3D viewport snapshot as PNG',
  'top.recordTitle': 'Record WebM/MP4 60fps video (+ 3D audio)',
  'top.recordAria': 'Record 60fps WebM/MP4 video with 3D audio',
  'top.audioLabel': 'Audio',
  'top.audioTitle': '3D Doppler audio & collisions (Key M)',
  'top.audioAria': 'Toggle spatial 3D audio',
  'top.shareLabel': 'Share',
  'top.shareTitle': 'Copy shareable URL (up to 40 bodies)',
  'top.shareAria': 'Copy shareable system URL',
  'top.helpTitle': 'Quick guide & shortcuts (Key ?)',
  'top.helpAria': 'Help & keyboard shortcuts',
  'top.sidebarAria': 'Toggle control sidebar',

  // Explorer banner
  'mode.explorerBadge': 'Explorer Mode',
  'mode.explorerDesc': 'Advanced astrophysics tools are tucked away for a cleaner view.',
  'mode.upgradeBtn': 'Open Pro Lab',
  'mode.switchedToPro': 'Pro Lab enabled — GR 1PN, 2.5PN GW, Hohmann Δv & Telemetry unlocked!',
  'mode.switchedToExplorer': 'Switched to simplified Explorer mode.',

  // Missions Card
  'mission.sectionTitle': 'Lab Academy (5 Labs)',
  'mission.cardAria': 'Astrophysics lab missions',
  'mission.tabsAria': 'Choose a mission',
  'mission.resetTitle': 'Reset Academy progress',
  'mission.resetAria': 'Reset all mission progress',
  'mission.closeAria': 'Close missions panel',
  'mission.closeTitle': 'Close (L)',
  'mission.progressAria': 'Mission completion progress',
  'mission.loadPreset': 'Load recommended preset for this lab',
  'mission.badgeDone': 'Completed ✓',
  'mission.medalGold': 'Gold',
  'mission.medalSilver': 'Silver',
  'mission.medalBronze': 'Bronze',
  'mission.resetDoneToast': 'All Academy progress and medals have been reset.',
  'mission.completedToast': 'Lab completed: {title} ({medal})!',
  'mission.autoProToast': 'Switched to Pro Lab so you can access all controls for this mission.',

  // Body Inspector
  'insp.aria': 'Body inspector & controls',
  'insp.closeAria': 'Close Body Inspector',
  'insp.closeTitle': 'Close (Esc)',
  'insp.keplerAria': 'Keplerian orbital elements',
  'insp.around': 'Around: {name}',
  'insp.nameSr': 'Body name',
  'insp.namePlaceholder': 'Body name',
  'insp.colorSr': 'Color',
  'insp.colorTitle': 'Change body color',
  'insp.mass': 'Mass',
  'insp.radius': 'Radius',
  'insp.brake': '×0.75 Brake',
  'insp.brakeTitle': 'Reduce velocity by 25%',
  'insp.circular': 'Circularize',
  'insp.circularTitle': 'Set circular orbital velocity around the dominant attractor',
  'insp.boost': '×1.25 Boost',
  'insp.boostTitle': 'Increase velocity by 25%',
  'insp.hohmannTitle': 'Hohmann Transfer (Δv)',
  'insp.hohmannAria': 'Hohmann orbital transfer planner',
  'insp.hohmannTargetSr': 'Target orbit body',
  'insp.hohmannEmpty': 'Pick a target to compute Δv₁, Δv₂ & transfer time.',
  'insp.hohmannNeedTarget': 'Need at least 1 other body orbiting the same primary for Hohmann transfer.',
  'insp.hohmannPreview': 'Preview 3D',
  'insp.hohmannHidePreview': 'Hide preview',
  'insp.hohmannBurn': 'Burn Δv₁',
  'insp.follow': 'Follow cam',
  'insp.unfollow': 'Following',
  'insp.supernova': 'Supernova',
  'insp.supernovaTitle': 'Detonate into remnants conserving total mass & momentum',
  'insp.collapse': 'Black Hole',
  'insp.collapseTitle': 'Collapse body into a Black Hole in place',
  'insp.delete': 'Delete',
  'insp.deleteAria': 'Delete body',
  'insp.circularOk': 'Circularized {name}!',
  'insp.circularFail': 'No dominant attractor found for circularization.',
  'insp.hohmannBurnToast': 'Executed Δv₁ = {dv} burn on {name}!',
  'insp.hohmannNoBurn': 'No valid Δv burn data available.',
  'insp.supernovaToast': 'Supernova triggered (mass & momentum conserved)!',
  'insp.collapseToast': 'Collapsed {name} into a Black Hole!',
  'insp.deletedToast': 'Deleted {name}.',

  // Sidebar
  'side.aria': 'Simulation controls',
  'side.presets': 'Presets',
  'side.controls': 'Time & Physics Controls',
  'side.play': 'Play',
  'side.pause': 'Pause',
  'side.reverse': 'Rewind',
  'side.reverseActive': 'Rewinding',
  'side.reverseTitle': 'Rewind time to test Symplectic time-reversibility (Key T)',
  'side.reset': 'Reset',
  'side.undo': 'Undo',
  'side.undoTitle': 'Undo previous state (Ctrl+Z)',
  'side.redo': 'Redo',
  'side.redoTitle': 'Redo undone state (Ctrl+Y)',
  'side.speed': 'Time speed',
  'side.gravity': 'Gravity constant (G)',
  'side.scheme': 'Symplectic integrator',
  'side.schemeVerlet': 'Verlet 2nd',
  'side.schemeYoshida': 'Yoshida 4th',
  'side.integrator': 'Force solver',
  'side.intAuto': 'Auto',
  'side.intDirect': 'Direct',
  'side.intBh': 'Barnes-Hut',
  'side.theta': 'Barnes-Hut angle (θ)',
  'side.chkTrails': 'Orbit Trails',
  'side.chkCollisions': 'Merge Collisions',
  'side.chkRelativity': 'GR 1PN Precession',
  'side.chkGw': '2.5PN Grav. Waves',
  'side.chkTidal': 'Roche Tidal TDE',
  'side.chkHabitable': 'Habitable Zone',
  'side.chkSynodic': 'L1–L5 / Hill / Roche',
  'side.chkCoRotating': 'Co-Rotating Frame',
  'side.chkVectors': '3D Vectors (V / F)',
  'side.chkAsteroidBelt': 'Asteroid Belt (GPU)',
  'side.chkShaders': 'GLSL Shaders',
  'side.chkPredict': '80-Step Predictor',
  'side.chkGravityWell': 'Spacetime Well',
  'side.chkOctree': '3D Octree Wireframe',
  'side.quality': 'Graphics quality (GPU)',
  'side.telemetry': 'Telemetry Studio (Live)',
  'side.exportCsv': 'Export CSV',
  'side.exportCsvTitle': 'Download live telemetry data as CSV',
  'side.chartEnergy': 'Energy',
  'side.chartGw': 'GW Strain',
  'side.chartPhase': 'Phase-Space',
  'side.chartAria':
    'Live chart for system energy, LIGO gravitational wave strain and orbital phase-space',
  'side.diagDrift': 'Drift ΔE',
  'side.diagVirial': 'Virial 2K/|U|',
  'side.diagGw': 'GW |h| / GPU',
  'side.audioTitle': '3D Audio & LIGO Chirp',
  'side.audioHint':
    'Radial Doppler shift, synthesized LIGO chirp on black hole mergers & live audio muxing into recorded videos.',
  'side.volume': 'Master volume',
  'side.resonance': 'Orbital Resonance (Music of the Spheres)',
  'side.spawnTitle': 'Spawn Bodies (H-R Templates)',
  'side.spawnHint':
    'Pick a template or customize parameters, then slingshot-drag to preview 80 steps before launch.',
  'side.hrRocky': 'Rocky (Terra)',
  'side.hrComet': 'Comet',
  'side.hrGas': 'Gas (Jove)',
  'side.hrRedDwarf': 'Red Dwarf M',
  'side.hrBlueGiant': 'Blue Giant O',
  'side.hrBlackhole': 'Black Hole',
  'side.kindPlanet': 'Planet',
  'side.kindStar': 'Star',
  'side.kindBlackhole': 'Black Hole',
  'side.spawnOn': 'Enable {kind} launch mode',
  'side.spawnOff': 'Launch mode active (Esc exit)',
  'side.spawnMass': 'Mass',
  'side.spawnRadius': 'Radius',
  'side.spawnColor': 'Color / Spectral Hue',
  'side.storageTitle': 'Snapshots, Bookmarks & Studio',
  'side.storageHint':
    'Save Scene Bookmarks for instant A/B compare, export/import .celestia.json v5, or record 60fps WebM/MP4 video with 3D audio.',
  'side.bmPlaceholder': 'Bookmark name (e.g. Pre-impact)...',
  'side.bmSave': 'Save',
  'side.bmSaveTitle': 'Save current state to Bookmarks',
  'side.exportJson': 'Export JSON',
  'side.importJson': 'Import JSON',
  'side.recordVideo': 'Record Video',
  'side.stopVideo': 'Stop Rec',
  'side.snapshotPng': 'PNG Shot',
  'side.autoOrbit': 'Auto Orbit',
  'side.zenMode': 'Zen Mode',
  'side.cmdBtn': 'Palette (Ctrl+K)',
  'side.helpBtn': 'Shortcuts (?)',
  'side.bodiesTitle': 'Body List',
  'side.clearFollow': 'Stop follow',
  'side.bodiesNote': 'Showing top {shown}/{total} heaviest bodies.',
  'side.bodiesEmpty': 'No bodies in the system yet.',

  // Footer hints
  'hint.aria': 'Keyboard shortcuts',
  'hint.cmd': 'Commands',
  'hint.undo': 'Undo',
  'hint.play': 'Play/Pause',
  'hint.reverse': 'Rewind',
  'hint.spawn': 'Launch',
  'hint.missions': 'Academy',
  'hint.help': 'Shortcuts',

  // Command Palette
  'cmd.title': 'Command Palette',
  'cmd.placeholder': 'Search presets, bodies, physics commands or bookmarks...',
  'cmd.listAria': 'Command palette results',
  'cmd.empty': 'No matching command or celestial body found.',
  'cmd.catPreset': 'Preset',
  'cmd.catBookmark': 'Bookmark',
  'cmd.catBody': 'Body',
  'cmd.catControl': 'Control',
  'cmd.catHistory': 'History',
  'cmd.catPhysics': 'Physics',
  'cmd.catDisplay': 'Display',
  'cmd.catCamera': 'Camera',
  'cmd.catGraphics': 'Graphics',
  'cmd.catStudio': 'Studio',
  'cmd.catSystem': 'System',

  // Help Modal
  'help.title': 'Quick Guide & Shortcuts v5.1',
  'help.closeAria': 'Close dialog',
  'help.replayTour': 'Replay 3-step Tour',
  'help.step1Html':
    '<strong>Try Binary Black Hole Merger (LIGO)</strong>: turn on <em>Pro Lab</em>, <em>2.5PN Grav. Waves</em>, <em>Spacetime Well</em> &amp; <em>3D Audio</em> to watch quadrupole ripples and hear the <em>LIGO Chirp</em>.',
  'help.step2Html':
    '<strong>Click any 3D body for Inspector &amp; Hohmann Transfer</strong>: inspect 6 Keplerian elements (a, e, i, T, PE/AP, Hill Sphere), preview 3D transfer arcs and fire <em>Burn Δv₁</em>.',
  'help.step3Html':
    '<strong>Enable L1–L5 / Hill / Roche &amp; Co-Rotating Frame</strong> in the Lagrange preset; use <kbd>Ctrl+K</kbd> for Command Palette, <kbd>Ctrl+Z</kbd> for Undo, and <em>VI / EN</em> to switch language.',
  'help.scCmd': 'Command Palette',
  'help.scUndo': 'Undo / Redo',
  'help.scPlay': 'Play / Pause',
  'help.scReverse': 'Time rewind',
  'help.scSpawn': 'Slingshot launch mode',
  'help.scVectors': 'Toggle 3D vectors (V/F)',
  'help.scGr': 'GR 1PN precession',
  'help.scMissions': 'Lab Academy (5 Labs)',
  'help.scZen': 'Zen cinema mode (hide HUD)',
  'help.scAudio': '3D Audio & LIGO Chirp',
  'help.scAutoOrbit': 'Auto-orbit camera',
  'help.scCamera': 'Reset camera view',
  'help.scReset': 'Reset current preset / system',
  'help.scHelp': 'Open guide & shortcuts',
  'help.scEsc': 'Close Inspector / modal',
  'side.schemeGroupAria': 'Select Symplectic integrator',
  'side.integratorGroupAria': 'Select gravity solver',
  'side.qualityGroupAria': 'Select graphics quality tier',
  'side.chartGroupAria': 'Telemetry chart mode',
  'side.hrGroupAria': 'Quick H-R diagram body templates',
  'side.kindGroupAria': 'New body type',
  'side.bmNameSr': 'Bookmark name',
  'side.bmListAria': 'Scene Bookmarks list',
  'body.badgeBh': 'BH',
  'body.badgeStar': 'Star',
  'body.followTitle': 'Follow body with camera',
  'body.followAria': 'Follow {name}',
  'body.deleteTitle': 'Delete body',
  'body.deleteAria': 'Delete {name}',
  'mobile.bodiesUnit': 'bodies',

  // Onboarding Tour (3 steps)
  'tour.aria': '3-step quick tour',
  'tour.stepCounter': 'Step {cur}/{total}',
  'tour.skip': 'Skip',
  'tour.back': 'Back',
  'tour.next': 'Next',
  'tour.finish': 'Start Exploring',
  'tour.step1Title': 'Explore in 3D',
  'tour.step1Body':
    'Drag to orbit, scroll to zoom. Click any star, planet, or black hole to open the Body Inspector and lock the camera.',
  'tour.step2Title': 'Presets & Slingshot Launch',
  'tour.step2Body':
    'Switch across 9 curated presets (Solar System, Gargantua, LIGO Merger...). Press S to slingshot-drag new planets or stars.',
  'tour.step3Title': 'Pro Lab & VI/EN Language',
  'tour.step3Body':
    'Explorer Mode keeps controls clean. Toggle Pro Lab anytime to unlock GR 1PN, 2.5PN GW, Hohmann Δv, Telemetry & Ctrl+K.',

  // Common dynamic toasts & labels
  'toast.audioOn': 'Spatial 3D audio enabled.',
  'toast.audioOff': 'Audio muted.',
  'toast.undoEmpty': 'Nothing to undo yet.',
  'toast.redoEmpty': 'Nothing to redo.',
  'toast.undone': 'Undone',
  'toast.redone': 'Redone',
  'toast.csvEmpty': 'Not enough telemetry samples to export CSV.',
  'toast.csvDone': 'Exported telemetry CSV ({count} samples)!',
  'toast.snapshotFail': 'Unable to capture WebGL canvas in this browser.',
  'toast.snapshotLost': 'Cannot capture snapshot while WebGL context is lost.',
  'toast.snapshotDone': 'Saved clean 3D PNG snapshot!',
  'toast.exportLoading': 'Loading system, please try again in a moment...',
  'toast.exportEmpty': 'System is empty, nothing to export.',
  'toast.exportDone': 'Exported JSON v5 snapshot ({count} bodies)!',
  'toast.importInvalid': 'Invalid file or unsupported .celestia.json format.',
  'toast.importError': 'Could not read the selected JSON file.',
  'toast.importDone': 'Imported "{label}" ({count} bodies)!',
  'toast.bmEmpty': 'System is empty, cannot save bookmark.',
  'toast.bmTooLarge': 'Over 400 bodies: use "Export JSON" instead of browser bookmarks.',
  'toast.bmFail': 'Could not save bookmark (browser storage quota reached).',
  'toast.bmSaved': 'Saved bookmark: "{name}"!',
  'toast.bmLoaded': 'Loaded bookmark: {name}',
  'toast.bmDeleted': 'Deleted bookmark.',
  'toast.shareEmpty': 'Need at least 1 body to generate a share link.',
  'toast.shareCopied': 'Share URL copied to clipboard!',
  'toast.shareTruncated': 'Link copied (top 40 heaviest bodies).',
  'toast.langSwitched': 'Switched language to English.',
  'toast.resetImported': 'Reset imported system: {label}',
  'toast.webglLost': 'WebGL context lost — waiting to restore...',
  'toast.webglRestored': 'WebGL graphics context restored!',
  'toast.orbitPreview': 'Predicted orbit (80 steps)',
  'toast.orbitCollision': 'Collision warning in {steps} steps',
  'toast.orbitEscape': 'Escape trajectory (Hyperbolic)',
  'toast.orbitPredOff': 'Dragging launch (Predictor off)',
  'toast.orbitPredCollision': 'Collision risk: {name}',
  'toast.orbitPredRoche': 'Roche TDE warning near {name}!',
  'toast.orbitPredEscape': 'Escape trajectory (Escape • 80 steps)',
  'toast.orbitPredBound': 'Bound orbit (Bound • 80 steps)',
  'toast.reverseOn': 'Time rewind active (dt < 0) — Symplectic reversibility preserved!',
  'toast.reverseOff': 'Returned to forward time.',
  'toast.autoOrbitOn': 'Cinematic auto-orbit enabled.',
  'toast.autoOrbitOff': 'Auto-orbit disabled.',
  'toast.zenOn': 'Zen cinema mode — press H to restore HUD.',
  'toast.recSaved': 'Saved {ext} video ({sec}s, 60fps)!',
  'toast.recStartedAudio': 'Recording 60fps video with spatial 3D audio...',
  'toast.recStartedSilent': 'Recording clean 60fps video from 3D viewport...',
  'toast.spawned': 'Launched {name} (m={mass}, v={speed})',
  'toast.tdeEvent': 'Tidal Disruption Event (TDE)! Body crossed the Roche limit.',
  'toast.mergerEvent': 'Black hole merger (LIGO Chirp)! Gravitational waves rippling across spacetime!',
  'toast.engineError': 'Physics engine warning: {msg}',
  'toast.shareTruncatedFull': 'Copied URL ({encoded}/{total} heaviest bodies). Use "Export JSON" for 100%!',
  'toast.shareCopiedFull': 'Copied shareable system URL (v2 full parameters)!',
  'toast.shareUpdatedUrl': 'Updated address bar URL for you to copy.',
  'toast.shareUseJson': 'Over 40 bodies: use "Export JSON" in the panel to share everything.',
  'toast.qualitySwitched': 'Graphics quality switched to {tier}.',
  'toast.relativityOn': 'GR 1PN enabled (Einstein perihelion precession & real ISCO).',
  'toast.relativityOff': 'Switched back to pure Newtonian gravity.',
  'toast.gwOn': '2.5PN Gravitational Waves enabled — binaries will inspiral & emit LIGO chirps!',
  'toast.gwOff': '2.5PN gravitational-wave radiation disabled.',
  'toast.tidalOn': 'Roche limit enabled — planets skimming black holes will undergo TDE!',
  'toast.tidalOff': 'Tidal Disruption (Roche) disabled.',
  'toast.hzOn': 'Habitable Zone overlay enabled (Goldilocks Zone & Frost Line).',
  'toast.hzOff': 'Habitable Zone overlay hidden.',
  'toast.synodicOn': 'Lagrange L1–L5 points, Hill Sphere (green) & Roche shell (red) enabled.',
  'toast.synodicOff': 'Lagrange L1–L5 & Roche overlay hidden.',
  'toast.corotatingOn': 'Co-Rotating Frame enabled — watch L4/L5 tadpole orbits clearly!',
  'toast.corotatingOff': 'Returned to inertial reference frame.',
  'toast.beltOn': 'GPU-Instanced 3D Asteroid Belt enabled (0% CPU cost).',
  'toast.beltOff': '3D Asteroid Belt hidden.',
  'toast.resonanceOn': 'Orbital resonance enabled — pentatonic chimes play at periapsis.',
  'toast.resonanceOff': 'Orbital resonance disabled.',
  'toast.vectorsOn': '3D vectors enabled: Velocity (Cyan) & Gravity accel (Orange).',
  'toast.vectorsOff': '3D vectors hidden.',
  'toast.shadersOn': '17 Custom GLSL Shaders enabled (Plasma, Coronal Loops, GW Ripples, Eclipses, Belt).',
  'toast.shadersOff': 'Switched to standard PBR materials.',
  'toast.octreeOn': '3D Barnes-Hut Octree wireframe enabled (BFS traversal).',
  'toast.octreeOff': '3D Barnes-Hut Octree wireframe hidden.',
  'toast.sharedSystemLoaded': 'Loaded planetary system from share link!',
  'toast.sharedSystemLabel': 'Shared URL System',
  'toast.currentState': 'Current state',
  'toast.deleteBodyAction': 'Delete body',
  'toast.spawnBodyAction': 'Launch new body',
  'toast.beforeImport': 'Before importing "{label}"',
  'toast.bmLoadBtn': 'Load',
  'toast.bmDelBtn': 'Delete'
};

export const PRESET_TRANSLATIONS_EN: Record<
  string,
  { name: string; tag: string; description: string }
> = {
  'solar-mini': {
    name: 'Mini Solar System',
    tag: 'Stable',
    description: 'Central star with rocky worlds, gas giant, moon and an eccentric comet.'
  },
  'binary-stars': {
    name: 'Binary Stars',
    tag: 'Complex',
    description: 'Two equal-mass stars orbiting their barycenter with circumbinary planets.'
  },
  'figure-eight': {
    name: '3-Body Figure-8',
    tag: 'Yoshida 4',
    description: 'Chenciner–Montgomery periodic orbit ideal for testing Symplectic rewind.'
  },
  'lagrange-trojans': {
    name: 'Lagrange Points L4/L5',
    tag: 'Orbital Mechanics',
    description: 'Trojan swarm locked at L4/L5 and JWST-X perched near L2.'
  },
  'accretion-disk': {
    name: 'Accretion Disk (Collisions)',
    tag: '24 Bodies',
    description: 'Dense swirling disk demonstrating inelastic merging and shockwaves.'
  },
  'black-hole-system': {
    name: 'Gargantua Black Hole',
    tag: 'GR 1PN • Jets',
    description: 'Relativistic accretion disk, photon ring, polar jets and rosette precession.'
  },
  'tidal-disruption': {
    name: 'Tidal Disruption (TDE)',
    tag: 'Roche • GR 1PN',
    description: 'Icy and lava planets skimming inside the Roche limit for spaghettification.'
  },
  'binary-black-hole-merger': {
    name: 'Binary Black Hole Merger (LIGO)',
    tag: '2.5PN • GW Ripples',
    description: 'Two inspiraling black holes radiating 2.5PN quadrupole ripples and LIGO chirp.'
  },
  'galaxy-collision': {
    name: 'Galaxy Collision',
    tag: '1,600 Stars • BH',
    description: 'Two spiral galaxies with central supermassive black holes powered by Barnes-Hut.'
  }
};

export const MISSION_TRANSLATIONS_EN: Record<
  string,
  { title: string; badge: string; goal: string; hint: string }
> = {
  'habitable-engineer': {
    title: 'Habitable Zone Engineer',
    badge: 'Kepler • HZ',
    goal: 'Launch a new planet inside the host star Habitable Zone (teal ring) with eccentricity e < 0.22.',
    hint: 'Enable "Habitable Zone", press S to slingshot inside the teal band (or press Circularize in Inspector).'
  },
  'gravity-slingshot': {
    title: 'Escape Velocity Run',
    badge: 'Hyperbolic',
    goal: 'Launch, burn Δv, or boost any body onto a hyperbolic escape orbit (e > 1.05 and v > v_esc).',
    hint: 'Select a planet and boost speed / burn Δv, or press S and pull hard until the preview turns gold.'
  },
  'symplectic-rewind': {
    title: 'Symplectic Time Rewind',
    badge: 'Yoshida 4',
    goal: 'Switch to Yoshida 4th order and rewind (T) continuously for ≥ 1.5s with |ΔE| < 0.15%.',
    hint: 'Open "3-Body Figure-8", select Yoshida 4th, then press T to watch exact reversible orbits.'
  },
  'extreme-astrophysics': {
    title: 'Extreme Astrophysics',
    badge: 'TDE • GR',
    goal: 'Enable GR 1PN or Roche TDE and observe/trigger a Tidal Disruption, Supernova, or Black Hole collapse.',
    hint: 'Load "Tidal Disruption (TDE)" or trigger Supernova / Collapse inside Body Inspector.'
  },
  'ligo-gw-hunter': {
    title: 'Gravitational Wave Hunter',
    badge: 'LIGO • 2.5PN',
    goal: 'Enable 2.5PN Gravitational Waves and capture a binary black hole merger chirp.',
    hint: 'Load "Binary Black Hole Merger (LIGO)", turn on Spacetime Well & 3D Audio to watch and hear the chirp.'
  }
};

export function t(
  key: TranslationKey,
  locale: Locale,
  params?: Record<string, string | number>
): string {
  const dict = locale === 'en' ? TRANSLATIONS_EN : TRANSLATIONS_VI;
  let text: string = dict[key] ?? TRANSLATIONS_VI[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function getPresetLocalized(
  preset: { id: string; name: string; tag: string; description: string },
  locale: Locale
): { name: string; tag: string; description: string } {
  if (locale === 'en' && PRESET_TRANSLATIONS_EN[preset.id]) {
    return PRESET_TRANSLATIONS_EN[preset.id];
  }
  return { name: preset.name, tag: preset.tag, description: preset.description };
}

export function getMissionLocalized(
  mission: { id: string; title: string; badge: string; goal: string; hint: string },
  locale: Locale
): { title: string; badge: string; goal: string; hint: string } {
  if (locale === 'en' && MISSION_TRANSLATIONS_EN[mission.id]) {
    return MISSION_TRANSLATIONS_EN[mission.id];
  }
  return { title: mission.title, badge: mission.badge, goal: mission.goal, hint: mission.hint };
}

/**
 * Áp bản dịch tĩnh cho toàn bộ DOM có data-i18n*.
 * Lưu ý: KHÔNG gắn data-i18n trực tiếp lên nút chứa SVG icon; chỉ gắn vào <span> chữ bên trong.
 */
export function applyDomTranslations(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;

  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n as TranslationKey;
    if (key in TRANSLATIONS_VI) {
      el.textContent = t(key, locale);
    }
  });

  document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    const key = el.dataset.i18nHtml as TranslationKey;
    if (key in TRANSLATIONS_VI) {
      el.innerHTML = t(key, locale);
    }
  });

  document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
    const key = el.dataset.i18nTitle as TranslationKey;
    if (key in TRANSLATIONS_VI) {
      el.title = t(key, locale);
    }
  });

  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    const key = el.dataset.i18nAria as TranslationKey;
    if (key in TRANSLATIONS_VI) {
      el.setAttribute('aria-label', t(key, locale));
    }
  });

  document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder as TranslationKey;
    if (key in TRANSLATIONS_VI) {
      el.placeholder = t(key, locale);
    }
  });
}
