import type { BankQuestion, TargetGroup } from '../types/survey.ts';

export const PASS_THRESHOLDS: Record<TargetGroup, { minCorrect: number; minPercent: number }> = {
  'CBQL/GV/NV': { minCorrect: 16, minPercent: 80 },
  'Học sinh': { minCorrect: 15, minPercent: 75 },
};

export const EXAM_DURATION_SECONDS = 20 * 60; // 20 phút
export const MAX_VIOLATIONS = 10;

export const STAFF_QUESTIONS: BankQuestion[] = [
  {
    id: 'gv-01',
    bank: 'CBQL/GV/NV',
    number: 1,
    topic: 'Căn cứ pháp lý & văn bản chỉ đạo',
    prompt:
      'Tài liệu tập huấn cho giáo viên về hỗ trợ học sinh tương tác an toàn trên không gian mạng được phê duyệt và ban hành theo văn bản nào của Bộ Giáo dục và Đào tạo?',
    options: [
      { id: 'A', text: 'Quyết định số 168/QĐ-BGDĐT ngày 12/11/2026.' },
      { id: 'B', text: 'Quyết định số 3308/QĐ-BGDĐT ngày 12/11/2026.' },
      { id: 'C', text: 'Công văn số 8284/BGDĐT-HSSV ngày 18/11/2026.' },
      { id: 'D', text: 'Thông tư số 02/2025/TT-BGDĐT ngày 10/01/2025.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Căn cứ Quyết định số 3308/QĐ-BGDĐT ngày 12/11/2026 của Bộ trưởng Bộ Giáo dục và Đào tạo về việc phê duyệt Tài liệu tập huấn cho giáo viên về hỗ trợ học sinh tương tác an toàn trên không gian mạng. Công văn 8284/BGDĐT-HSSV là văn bản hướng dẫn triển khai nhiệm vụ, còn Thông tư 02/2025/TT-BGDĐT là văn bản ban hành Khung năng lực số.',
  },
  {
    id: 'gv-02',
    bank: 'CBQL/GV/NV',
    number: 2,
    topic: 'Căn cứ pháp lý & văn bản chỉ đạo',
    prompt:
      'Tài liệu tập huấn ban hành kèm theo Quyết định số 3308/QĐ-BGDĐT được cấu trúc thành bao nhiêu chuyên đề cốt lõi?',
    options: [
      { id: 'A', text: '04 chuyên đề.' },
      { id: 'B', text: '05 chuyên đề.' },
      { id: 'C', text: '06 chuyên đề.' },
      { id: 'D', text: '08 chuyên đề.' },
    ],
    correctOptionId: 'C',
    explanation:
      'Tài liệu tập huấn kèm theo QĐ 3308 gồm đúng 06 chuyên đề cốt lõi: Chuyên đề 1 (Tổng quan môi trường mạng và căn cứ pháp lý), Chuyên đề 2 (Nhận diện rủi ro theo mô hình 4C), Chuyên đề 3 (Tích hợp giáo dục an toàn mạng), Chuyên đề 4 (Kỹ năng tiếp nhận, hỗ trợ học sinh), Chuyên đề 5 (Phối hợp nhà trường - gia đình - xã hội), và Chuyên đề 6 (Thực hành nghiên cứu tình huống điển hình).',
  },
  {
    id: 'gv-03',
    bank: 'CBQL/GV/NV',
    number: 3,
    topic: 'Căn cứ pháp lý & văn bản chỉ đạo',
    prompt:
      'Theo Quyết định số 3308/QĐ-BGDĐT, mục tiêu tổng quát của công tác tập huấn là nâng cao năng lực cho giáo viên trên những phương diện cốt lõi nào?',
    options: [
      {
        id: 'A',
        text: 'Chuyên môn lập trình phần mềm và cài đặt tường lửa bảo mật cho hệ thống mạng trường học.',
      },
      {
        id: 'B',
        text: 'Giáo dục kỹ năng; Nhận diện nguy cơ; Thực hiện hỗ trợ ban đầu và xử lý sự cố; Phối hợp với gia đình và xã hội.',
      },
      {
        id: 'C',
        text: 'Kiểm tra, thẩm vấn học sinh vi phạm an ninh mạng và thu giữ điện thoại di động.',
      },
      {
        id: 'D',
        text: 'Báo cáo xử lý hình sự trực tiếp các vụ việc vi phạm pháp luật trên không gian mạng.',
      },
    ],
    correctOptionId: 'B',
    explanation:
      'Mục tiêu bồi dưỡng của Tài liệu tập huấn tập trung vào 04 năng lực sư phạm của người thầy: (1) Giáo dục kỹ năng tương tác an toàn; (2) Nhận diện, phát hiện sớm nguy cơ; (3) Hỗ trợ ban đầu và xử lý sự cố đúng quy trình; (4) Phối hợp với gia đình và các tổ chức xã hội. Giáo viên không có chức năng thẩm vấn hình sự hay thay thế cơ quan an ninh điều tra.',
  },
  {
    id: 'gv-04',
    bank: 'CBQL/GV/NV',
    number: 4,
    topic: 'Khung nguy cơ 4C & công nghệ mới',
    prompt:
      "Khung phân loại nguy cơ trực tuyến '4C' được giới thiệu trong Chuyên đề 2 của Tài liệu tập huấn bao gồm 4 nhóm nguy cơ nào?",
    options: [
      {
        id: 'A',
        text: 'Content (Nội dung) – Contact (Tiếp xúc) – Conduct (Hành vi) – Contract (Hợp đồng/Thương mại).',
      },
      {
        id: 'B',
        text: 'Computer (Máy tính) – Cloud (Điện toán đám mây) – Cyber (Không gian mạng) – Code (Mã độc).',
      },
      {
        id: 'C',
        text: 'Connection (Kết nối) – Control (Kiểm soát) – Caution (Cảnh giác) – Care (Chăm sóc).',
      },
      {
        id: 'D',
        text: 'Communication (Giao tiếp) – Community (Cộng đồng) – Crime (Tội phạm) – Copyright (Bản quyền).',
      },
    ],
    correctOptionId: 'A',
    explanation:
      'Mô hình 4C là chuẩn phân loại rủi ro trực tuyến quốc tế và được Bộ GDĐT đưa vào Chuyên đề 2 gồm: Content (tiếp cận nội dung xấu độc, bạo lực), Contact (người lạ tiếp cận, dụ dỗ, thao túng), Conduct (hành vi tiêu cực như bắt nạt mạng, phát tán tin giả), và Contract (bẫy hợp đồng, lừa đảo tài chính, cờ bạc trực tuyến).',
  },
  {
    id: 'gv-05',
    bank: 'CBQL/GV/NV',
    number: 5,
    topic: 'Khung nguy cơ 4C & công nghệ mới',
    prompt:
      'Nguy cơ học sinh bị kẻ xấu sử dụng công nghệ Deepfake (trí tuệ nhân tạo giả mạo hình ảnh, giọng nói) để tống tiền hoặc bôi nhọ thuộc nhóm nguy cơ nào trong mô hình 4C và vi phạm văn bản luật nào?',
    options: [
      { id: 'A', text: 'Chỉ thuộc nguy cơ Contract; vi phạm Luật Thương mại.' },
      {
        id: 'B',
        text: 'Thuộc nguy cơ Content (Nội dung giả mạo) và Contact (Tiếp xúc lừa đảo); vi phạm nghiêm trọng Luật An ninh mạng năm 2025.',
      },
      { id: 'C', text: 'Thuộc nguy cơ Computer; vi phạm Luật Giáo dục.' },
      { id: 'D', text: 'Không thuộc rủi ro an toàn mạng mà chỉ là trò đùa kỹ thuật số.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Deepfake tạo ra nội dung giả mạo độc hại (Content) và được sử dụng để tiếp cận, thao túng nạn nhân (Contact). Hành vi tạo dựng, phát tán video/hình ảnh deepfake giả mạo để lừa đảo hoặc xúc phạm danh dự cá nhân là hành vi bị nghiêm cấm theo Luật An ninh mạng năm 2025 số 116/2025/QH15.',
  },
  {
    id: 'gv-06',
    bank: 'CBQL/GV/NV',
    number: 6,
    topic: 'Căn cứ pháp lý & văn bản chỉ đạo',
    prompt:
      'Điều 24 Luật Bảo vệ dữ liệu cá nhân năm 2025 (Luật số 91/2025/QH15) quy định nguyên tắc cốt lõi nào khi xử lý dữ liệu cá nhân của trẻ em/học sinh?',
    options: [
      {
        id: 'A',
        text: 'Nhà trường và giáo viên có toàn quyền công khai thông tin học sinh lên website trường mà không cần hỏi ý kiến.',
      },
      {
        id: 'B',
        text: 'Phải có sự đồng ý của cha mẹ/người giám hộ và của chính trẻ em từ đủ 7 tuổi trở lên; bảo đảm quyền riêng tư bí mật đời sống cá nhân.',
      },
      {
        id: 'C',
        text: 'Chỉ cần học sinh đồng ý bằng miệng mà không cần có sự chấp thuận của cha mẹ.',
      },
      {
        id: 'D',
        text: 'Dữ liệu học sinh được coi là tài sản chung của lớp học, ai cũng có quyền chia sẻ.',
      },
    ],
    correctOptionId: 'B',
    explanation:
      'Điều 24 Luật Bảo vệ dữ liệu cá nhân năm 2025 quy định chặt chẽ: Việc xử lý dữ liệu cá nhân của trẻ em phải bảo đảm quyền và lợi ích tốt nhất của trẻ; phải có sự đồng ý của trẻ em từ đủ 7 tuổi trở lên và của cha, mẹ hoặc người giám hộ. Do đó, giáo viên và nhà trường tuyệt đối không được tự ý công khai bảng điểm chi tiết, hình ảnh riêng tư học sinh lên mạng xã hội khi chưa được phép.',
  },
  {
    id: 'gv-07',
    bank: 'CBQL/GV/NV',
    number: 7,
    topic: 'Phương pháp dạy học trải nghiệm & tích hợp',
    prompt:
      'Chu trình học tập trải nghiệm của David Kolb được Chuyên đề 3 khuyến nghị áp dụng trong giảng dạy an toàn mạng gồm 4 bước theo trình tự chuẩn nào?',
    options: [
      { id: 'A', text: 'Thuyết trình lý thuyết → Làm bài kiểm tra → Cho điểm → Nhắc nhở.' },
      {
        id: 'B',
        text: '1. Trải nghiệm cụ thể → 2. Quan sát, phản hồi/chia sẻ → 3. Khái quát hóa khái niệm → 4. Thử nghiệm tích cực/Vận dụng.',
      },
      { id: 'C', text: '1. Khái niệm → 2. Bài tập → 3. Khảo sát → 4. Đánh giá.' },
      { id: 'D', text: '1. Cảnh báo hậu quả → 2. Xem video → 3. Ký cam kết → 4. Kiểm tra.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Tài liệu tập huấn (Chuyên đề 3) nhấn mạnh phương pháp giáo dục kỹ năng số phải đi qua chu trình học tập trải nghiệm 4 bước của Kolb: Bắt đầu từ tình huống trải nghiệm thực tế → Học sinh cùng thảo luận, chia sẻ cảm xúc/góc nhìn → Giáo viên khái quát hóa thành nguyên tắc an toàn số → Học sinh vận dụng thực hành giải quyết tình huống tương tự.',
  },
  {
    id: 'gv-08',
    bank: 'CBQL/GV/NV',
    number: 8,
    topic: 'Phương pháp dạy học trải nghiệm & tích hợp',
    prompt:
      'Hình thức tích hợp nội dung an toàn mạng vào các môn học chính khóa ở trường THPT được định hướng thực hiện như thế nào để bảo đảm tính khả thi, không gây quá tải chương trình?',
    options: [
      {
        id: 'A',
        text: "Mở thêm môn học mới bắt buộc mang tên 'An toàn không gian mạng' với thời lượng 2 tiết/tuần.",
      },
      {
        id: 'B',
        text: 'Lồng ghép linh hoạt từ 5 – 15 phút vào bài học có nội dung tương đồng hoặc thiết kế chủ đề dạy học tích hợp liên môn theo Chương trình GDPT 2018.',
      },
      { id: 'C', text: 'Chỉ giao bài tập về nhà cho học sinh tự làm mà không giảng dạy trên lớp.' },
      { id: 'D', text: 'Chuyển toàn bộ nội dung sang cho Đoàn trường triển khai trong tiết chào cờ.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Theo hướng dẫn tại Chuyên đề 3 và CV 6310/SGDĐT, giáo viên không cắt xén chương trình chính khóa mà lồng ghép tinh gọn từ 5 – 15 phút vào phần khởi động hoặc vận dụng của các bài học có liên quan (Tin học, GDKT&PL, Ngữ văn, Sinh học...), hoặc tổ chức theo chuyên đề Hoạt động trải nghiệm, hướng nghiệp.',
  },
  {
    id: 'gv-09',
    bank: 'CBQL/GV/NV',
    number: 9,
    topic: 'Phương pháp dạy học trải nghiệm & tích hợp',
    prompt:
      'Môn học nào trong chương trình THPT có điều kiện thuận lợi nhất để tích hợp chuyên sâu các chủ đề: Quản lý dấu chân số, mã hóa dữ liệu, an toàn tài khoản và phòng chống mã độc?',
    options: [
      { id: 'A', text: 'Môn Giáo dục thể chất.' },
      { id: 'B', text: 'Môn Lịch sử.' },
      { id: 'C', text: 'Môn Tin học.' },
      { id: 'D', text: 'Môn Hóa học.' },
    ],
    correctOptionId: 'C',
    explanation:
      "Chương trình môn Tin học cấp THPT (Chương trình GDPT 2018) có các mạch kiến thức trực tiếp về 'Xã hội tri thức và thế giới số', 'Hệ điều hành và phần mềm ứng dụng', 'Bảo mật và an toàn thông tin mạng', là môi trường thuận lợi nhất để tích hợp chuyên sâu các kỹ năng công nghệ an toàn.",
  },
  {
    id: 'gv-10',
    bank: 'CBQL/GV/NV',
    number: 10,
    topic: 'Quy trình hỗ trợ xử lý sự cố',
    prompt:
      'Khi học sinh tìm đến giáo viên chia sẻ việc bị kẻ xấu đe dọa tống tiền bằng hình ảnh nhạy cảm trên mạng, phản ứng ban đầu nào của giáo viên là ĐÚNG NGUYÊN TẮC sư phạm và tâm lý học đường?',
    options: [
      {
        id: 'A',
        text: 'Lập tức trách mắng học sinh vì đã nhẹ dạ gửi ảnh cho người lạ, yêu cầu viết bản kiểm điểm.',
      },
      {
        id: 'B',
        text: "Bình tĩnh lắng nghe, thấu cảm, khẳng định 'Đó không phải lỗi của em', cam kết hỗ trợ, ổn định tâm lý và bảo mật thông tin.",
      },
      {
        id: 'C',
        text: 'Đăng ngay thông tin sự việc lên nhóm Zalo giáo viên để cảnh báo toàn trường.',
      },
      {
        id: 'D',
        text: 'Yêu cầu học sinh tự chuyển tiền cho kẻ xấu để sự việc không bị lộ ra ngoài.',
      },
    ],
    correctOptionId: 'B',
    explanation:
      "Chuyên đề 4 quy định nguyên tắc 'Hỗ trợ tâm lý ban đầu': Giáo viên phải giữ bình tĩnh, lắng nghe không phán xét, tuyệt đối không đổ lỗi cho nạn nhân ('victim-blaming'). Câu nói cốt lõi cần khẳng định là 'Em an toàn ở đây, đây không phải lỗi của em, thầy cô sẽ cùng em giải quyết'. Bảo mật thông tin là điều kiện tiên quyết để học sinh tin tưởng.",
  },
  {
    id: 'gv-11',
    bank: 'CBQL/GV/NV',
    number: 11,
    topic: 'Đạo đức nghề nghiệp & xử lý sự cố',
    prompt:
      'Nguyên tắc đạo đức nghề nghiệp nào dưới đây là BẮT BUỘC giáo viên phải tuân thủ nghiêm ngặt khi hỗ trợ học sinh gặp rủi ro trên không gian mạng?',
    options: [
      {
        id: 'A',
        text: 'Tự ý sử dụng quyền giáo viên để thẩm vấn, thu thập lời khai như cơ quan điều tra.',
      },
      {
        id: 'B',
        text: 'Yêu cầu học sinh chuyển tiếp toàn bộ ảnh nhạy cảm vào điện thoại cá nhân của giáo viên để lưu làm kỷ niệm.',
      },
      {
        id: 'C',
        text: 'Tuyệt đối không tự ý điều tra, thẩm vấn; không lưu giữ, sao chép hay phát tán hình ảnh/video nhạy cảm của học sinh.',
      },
      {
        id: 'D',
        text: 'Chia sẻ câu chuyện của học sinh lên mạng xã hội để tăng tương tác cảnh báo.',
      },
    ],
    correctOptionId: 'C',
    explanation:
      'Tài liệu tập huấn nêu rõ giới hạn trách nhiệm nghề nghiệp: Giáo viên là người trợ giúp sư phạm và tâm lý, không phải điều tra viên. Giáo viên không được tự ý thẩm vấn, không được lưu trữ hình ảnh nhạy cảm của học sinh trên thiết bị cá nhân (hành vi này có thể vi phạm pháp luật về bảo vệ hình ảnh trẻ em).',
  },
  {
    id: 'gv-12',
    bank: 'CBQL/GV/NV',
    number: 12,
    topic: 'Quy trình hỗ trợ xử lý sự cố',
    prompt:
      "Trong tình huống nào sau đây giáo viên KHÔNG ĐƯỢC cam kết 'giữ bí mật tuyệt đối' với học sinh khi tiếp nhận thông tin về sự cố mạng?",
    options: [
      { id: 'A', text: 'Khi học sinh bị điểm kém trong bài kiểm tra trắc nghiệm online.' },
      {
        id: 'B',
        text: 'Khi sự cố có nguy cơ đe dọa trực tiếp đến tính mạng, sức khỏe thể chất/tinh thần của học sinh hoặc có dấu hiệu tội phạm hình sự nguy hiểm.',
      },
      { id: 'C', text: 'Khi học sinh lỡ lời bình luận không hay về một bộ phim trên mạng.' },
      { id: 'D', text: 'Khi học sinh quên mật khẩu tài khoản học tập trực tuyến.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Nguyên tắc bảo mật có giới hạn (Chuyên đề 4): Khi sự việc đe dọa đến tính mạng (học sinh có ý định tự hại, tự tử), sức khỏe nghiêm trọng, hoặc bị xâm hại tình dục trẻ em, giáo viên phải giải thích rõ với học sinh rằng thầy/cô cần báo cáo Ban Giám hiệu, phối hợp gia đình và cơ quan chức năng để bảo vệ an toàn cho chính em.',
  },
  {
    id: 'gv-13',
    bank: 'CBQL/GV/NV',
    number: 13,
    topic: 'Quy trình hỗ trợ xử lý sự cố',
    prompt:
      'Quy tắc 5 bước tự bảo vệ khi gặp sự cố trên môi trường mạng mà giáo viên cần hướng dẫn, khắc sâu cho toàn thể học sinh là gì?',
    options: [
      {
        id: 'A',
        text: '1. Đăng bài bóc phốt – 2. Nhờ bạn bè chửi bới – 3. Tắt nguồn máy – 4. Bỏ học – 5. Đổi sim.',
      },
      {
        id: 'B',
        text: '1. DỪNG (Stop) – 2. CHẶN (Block) – 3. LƯU (Save/Screenshot) – 4. BÁO (Report nền tảng) – 5. KỂ (Share/Tell người lớn).',
      },
      {
        id: 'C',
        text: '1. Trả lời ngay – 2. Chuyển tiền – 3. Xóa tin nhắn – 4. Giữ im lặng – 5. Chấp nhận yêu cầu.',
      },
      {
        id: 'D',
        text: '1. Tìm địa chỉ đối tượng – 2. Đe dọa lại – 3. Cắt mạng internet – 4. Khóa máy – 5. Không nói với ai.',
      },
    ],
    correctOptionId: 'B',
    explanation:
      'Quy tắc 5 bước vàng: DỪNG (dừng tương tác, không tranh cãi) → CHẶN (chặn liên lạc của đối tượng xấu) → LƯU (chụp ảnh màn hình lưu bằng chứng, không xóa tin nhắn vì đây là bằng chứng xử lý) → BÁO (báo cáo vi phạm cho nền tảng mạng) → KỂ (chia sẻ ngay với cha mẹ, thầy cô, người tin cậy).',
  },
  {
    id: 'gv-14',
    bank: 'CBQL/GV/NV',
    number: 14,
    topic: 'Quy trình hỗ trợ xử lý sự cố',
    prompt:
      'Khi phát hiện học sinh bị bắt nạt trực tuyến nghiêm trọng (cyberbullying) dẫn đến hoảng loạn tâm lý, bộ phận chuyên môn nào trong nhà trường là đầu mối hỗ trợ tâm lý ban đầu?',
    options: [
      { id: 'A', text: 'Ban Thanh tra nhân dân.' },
      { id: 'B', text: 'Tổ Tư vấn tâm lý học sinh (Tư vấn học đường).' },
      { id: 'C', text: 'Tổ Văn phòng - Kế toán.' },
      { id: 'D', text: 'Ban Đại diện Cha mẹ học sinh toàn trường.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Theo Thông tư 18/2025/TT-BGDĐT và Chuyên đề 4, Tổ tư vấn tâm lý học đường là lực lượng nòng cốt được đào tạo để thực hiện sơ cứu tâm lý, tiếp nhận chia sẻ an toàn và kết nối can thiệp chuyên sâu khi học sinh bị khủng hoảng do bạo lực mạng.',
  },
  {
    id: 'gv-15',
    bank: 'CBQL/GV/NV',
    number: 15,
    topic: 'Quy trình hỗ trợ xử lý sự cố',
    prompt:
      'Tổng đài Quốc gia Bảo vệ Trẻ em tiếp nhận thông báo, phản ánh nguy cơ xâm hại trẻ em trên môi trường mạng trực 24/7 hoàn toàn miễn phí là số điện thoại nào?',
    options: [
      { id: 'A', text: '111.' },
      { id: 'B', text: '113.' },
      { id: 'C', text: '114.' },
      { id: 'D', text: '115.' },
    ],
    correctOptionId: 'A',
    explanation:
      'Tổng đài 111 là Tổng đài Quốc gia Bảo vệ Trẻ em (trực 24/7, miễn cước cuộc gọi), có thẩm quyền tiếp nhận phản ánh, tư vấn và kích hoạt mạng lưới can thiệp khẩn cấp đối với trẻ em và học sinh dưới 16 tuổi bị xâm hại hoặc gặp sự cố nguy hiểm trên mạng.',
  },
  {
    id: 'gv-16',
    bank: 'CBQL/GV/NV',
    number: 16,
    topic: 'Phối hợp nhà trường – gia đình – xã hội',
    prompt:
      'Theo Chuyên đề 5, phương thức phối hợp hiệu quả và nhân văn nhất giữa Giáo viên chủ nhiệm và Cha mẹ học sinh trong việc bảo đảm an toàn mạng cho con là gì?',
    options: [
      {
        id: 'A',
        text: 'Khuyên cha mẹ tịch thu hoàn toàn điện thoại và ngắt kết nối internet của học sinh đến hết lớp 12.',
      },
      {
        id: 'B',
        text: "Hướng dẫn cha mẹ cùng con xây dựng 'Quy ước số gia đình', làm gương trong ứng xử số, đồng hành thấu hiểu thay vì kiểm soát cực đoan.",
      },
      {
        id: 'C',
        text: 'Yêu cầu cha mẹ bí mật cài đặt phần mềm gián điệp theo dõi mọi tin nhắn riêng tư của học sinh.',
      },
      {
        id: 'D',
        text: 'Quy định mọi vi phạm của học sinh trên mạng thì cha mẹ đều phải chịu phạt tiền trước lớp.',
      },
    ],
    correctOptionId: 'B',
    explanation:
      "Chuyên đề 5 chỉ rõ cấm đoán cực đoan chỉ khiến học sinh giấu giếm rủi ro. Phương pháp tốt nhất là cha mẹ và nhà trường đồng hành, thiết lập 'Quy ước số gia đình' (thời lượng sử dụng, nguyên tắc tôn trọng quyền riêng tư) và tạo môi trường cởi mở để con chủ động tâm sự khi gặp sự cố.",
  },
  {
    id: 'gv-17',
    bank: 'CBQL/GV/NV',
    number: 17,
    topic: 'Phương pháp dạy học trải nghiệm & tích hợp',
    prompt:
      'Khung năng lực số dành cho người học trong hệ thống giáo dục quốc dân được Bộ Giáo dục và Đào tạo ban hành tại văn bản nào?',
    options: [
      { id: 'A', text: 'Thông tư số 02/2025/TT-BGDĐT.' },
      { id: 'B', text: 'Thông tư số 32/2018/TT-BGDĐT.' },
      { id: 'C', text: 'Nghị định số 147/2024/NĐ-CP.' },
      { id: 'D', text: 'Quyết định số 3308/QĐ-BGDĐT.' },
    ],
    correctOptionId: 'A',
    explanation:
      "Thông tư số 02/2025/TT-BGDĐT của Bộ GDĐT quy định Khung năng lực số cho người học, bao gồm các miền năng lực then chốt: Vận hành thiết bị, Khai thác dữ liệu, Giao tiếp và hợp tác số, Sáng tạo nội dung số, và đặc biệt là miền 'An toàn trên môi trường số'.",
  },
  {
    id: 'gv-18',
    bank: 'CBQL/GV/NV',
    number: 18,
    topic: 'Đạo đức nghề nghiệp & xử lý khủng hoảng',
    prompt:
      'Khi nhà trường xảy ra một vụ việc học sinh bị phát tán clip nhạy cảm trên mạng xã hội, hành vi nào của giáo viên vi phạm quy tắc xử lý khủng hoảng truyền thông?',
    options: [
      {
        id: 'A',
        text: 'Báo cáo ngay cho Ban Giám hiệu để phối hợp cơ quan chức năng gỡ bỏ clip và bảo vệ học sinh.',
      },
      { id: 'B', text: 'Bảo vệ thông tin danh tính của học sinh trước sự tò mò của dư luận.' },
      {
        id: 'C',
        text: 'Tự ý đăng tải quan điểm cá nhân, bàn luận chi tiết vụ việc hoặc chia sẻ clip lên trang Facebook cá nhân.',
      },
      { id: 'D', text: 'Động viên tâm lý, hỗ trợ học sinh ổn định tinh thần tại phòng tư vấn.' },
    ],
    correctOptionId: 'C',
    explanation:
      'Quy tắc phát ngôn và xử lý khủng hoảng truyền thông yêu cầu mọi thông tin phải thống nhất qua người phát ngôn chính thức của nhà trường. Giáo viên tuyệt đối không tự ý bình luận, bàn tán hay phát tán hình ảnh/clip vụ việc trên mạng xã hội vì sẽ làm gia tăng tổn thương cho học sinh và vi phạm pháp luật.',
  },
  {
    id: 'gv-19',
    bank: 'CBQL/GV/NV',
    number: 19,
    topic: 'Căn cứ pháp lý & tổ chức triển khai',
    prompt:
      'Để đánh giá thực chất hiệu quả triển khai Tài liệu tập huấn trong trường học, công tác khảo sát trực tuyến cần đáp ứng yêu cầu kỹ thuật nào?',
    options: [
      { id: 'A', text: 'Chỉ gửi link khảo sát cho học sinh khá giỏi làm thay cho cả lớp.' },
      {
        id: 'B',
        text: 'Phân luồng rõ đối tượng (CBQL, GV, HS từng khối lớp), bảo mật dữ liệu cá nhân người làm khảo sát và có thống kê định lượng cụ thể.',
      },
      { id: 'C', text: "Chỉ hỏi 1 câu duy nhất: 'Bạn đã đọc tài liệu chưa?'." },
      {
        id: 'D',
        text: 'Bắt buộc học sinh phải công khai điểm số khảo sát lên trang confession của trường.',
      },
    ],
    correctOptionId: 'B',
    explanation:
      'Công văn triển khai của nhà trường yêu cầu biểu mẫu khảo sát phải phân luồng theo 3 nhóm đối tượng (CBQL-TTCM, GV, HS khối 10-11-12) nhằm thống kê chính xác tỷ lệ hoàn thành, đo lường đúng kiến thức kỹ năng thực chất và bảo đảm an toàn dữ liệu cá nhân.',
  },
  {
    id: 'gv-20',
    bank: 'CBQL/GV/NV',
    number: 20,
    topic: 'Căn cứ pháp lý & tổ chức triển khai',
    prompt:
      'Vai trò cốt lõi của Tổ trưởng chuyên môn (TTCM) trong việc thực hiện Công văn triển khai của nhà trường là gì?',
    options: [
      {
        id: 'A',
        text: 'Chỉ nhận công văn và lưu vào cặp hồ sơ chuyên môn mà không cần tổ chức sinh hoạt tổ.',
      },
      {
        id: 'B',
        text: 'Là đầu mối điều phối: tổ chức sinh hoạt chuyên đề tổ, duyệt kế hoạch tích hợp bài dạy của GVBM, đôn đốc khảo sát và báo cáo BGH.',
      },
      {
        id: 'C',
        text: 'Thay mặt Hiệu trưởng trực tiếp xử phạt kỷ luật học sinh vi phạm trên mạng.',
      },
      { id: 'D', text: 'Tự viết giáo án mẫu cho tất cả các môn học trong tổ.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Theo Công văn số 168/CV-THPTTL, TTCM là đầu mối chịu trách nhiệm trực tiếp trước Hiệu trưởng trong việc điều phối sinh hoạt chuyên đề, kiểm tra kế hoạch dạy học tích hợp của GVBM, đôn đốc 100% giáo viên tham gia khảo sát và báo cáo tiến độ đúng thời hạn.',
  },
];

export const STUDENT_QUESTIONS: BankQuestion[] = [
  {
    id: 'hs-01',
    bank: 'Học sinh',
    number: 1,
    topic: 'Văn hóa số & dấu chân số',
    prompt:
      "Khái niệm 'Dấu chân số' (Digital Footprint) là gì và tại sao học sinh THPT cần phải có ý thức xây dựng dấu chân số tích cực ngay từ bây giờ?",
    options: [
      { id: 'A', text: 'Là số bước chân đi bộ được đo bởi đồng hồ thông minh.' },
      {
        id: 'B',
        text: 'Là toàn bộ lịch sử bài đăng, bình luận, hình ảnh, tương tác trên môi trường mạng; nó tồn tại lâu dài và ảnh hưởng trực tiếp đến xét tuyển đại học, học bổng du học và cơ hội nghề nghiệp tương lai.',
      },
      { id: 'C', text: 'Là kích cỡ dấu vân tay dùng để mở khóa màn hình điện thoại.' },
      { id: 'D', text: 'Là danh sách các trò chơi điện tử đã tải về máy tính cá nhân.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Dấu chân số (Digital Footprint) là toàn bộ vết tích kỹ thuật số mà mỗi cá nhân để lại trên internet. Các trường đại học, nhà tuyển dụng và tổ chức cấp học bổng ngày nay thường xuyên tra cứu dấu chân số của ứng viên. Những phát ngôn độc hại trong quá khứ có thể tước đi cơ hội tương lai của học sinh.',
  },
  {
    id: 'hs-02',
    bank: 'Học sinh',
    number: 2,
    topic: 'Phản biện tin giả & an toàn nội dung',
    prompt:
      'Khi lướt TikTok hoặc Facebook, em thấy một video có hình ảnh giật gân, kêu gọi chia sẻ gấp về một vụ việc chấn động tại địa phương nhưng chưa rõ nguồn gốc. Hành động văn minh và an toàn nhất của em là gì?',
    options: [
      {
        id: 'A',
        text: 'Chia sẻ ngay lập tức về trang cá nhân và gắn thẻ (tag) toàn bộ bạn bè vào để tăng tương tác.',
      },
      {
        id: 'B',
        text: "Áp dụng nguyên tắc 'Dừng lại – Kiểm tra – Hỏi': Không vội chia sẻ, kiểm chứng qua báo chí chính thống hoặc trang thông tin của cơ quan chức năng.",
      },
      {
        id: 'C',
        text: 'Sao chép video sang các nhóm chat Zalo của lớp để cùng bình luận, bàn tán.',
      },
      { id: 'D', text: 'Để lại bình luận thóa mạ các cá nhân có mặt trong video clip.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Nguyên tắc cốt lõi khi tiếp nhận thông tin trên mạng là 'Dừng lại trước khi chia sẻ'. Học sinh cần kiểm chứng bằng kỹ thuật đọc ngang (lateral reading), đối chiếu thông tin từ báo chí chính thống để tránh tiếp tay lan truyền tin giả (Content Risk), có thể bị phạt theo quy định pháp luật.",
  },
  {
    id: 'hs-03',
    bank: 'Học sinh',
    number: 3,
    topic: 'Văn hóa số & bảo vệ dữ liệu cá nhân',
    prompt:
      "Bạn cùng lớp chụp được một bức ảnh dìm 'khó đỡ' của một bạn khác và rủ em cùng đăng lên trang Confession ẩn danh của trường để 'troll cho vui'. Em nên xử lý như thế nào?",
    options: [
      {
        id: 'A',
        text: 'Ủng hộ nhiệt tình và viết thêm lời bình luận châm chọc để bài viết có nhiều lượt thích (like).',
      },
      {
        id: 'B',
        text: 'Từ chối tham gia và khuyên bạn không nên đăng vì vi phạm quyền riêng tư (Điều 24 Luật Bảo vệ DLCN) và có thể cấu thành hành vi bắt nạt trực tuyến (Cyberbullying).',
      },
      { id: 'C', text: 'Tải ảnh về máy và gửi vào nhóm chat khác để chế giễu bạn.' },
      { id: 'D', text: 'Đòi bạn kia phải khao trà sữa thì mới không đăng ảnh lên mạng.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Mọi người đều có quyền bí mật đời sống riêng tư. Việc đăng tải hình ảnh người khác mà không có sự đồng ý của họ là vi phạm Điều 24 Luật Bảo vệ dữ liệu cá nhân năm 2025. Hơn nữa, hành vi chế giễu ngoại hình, 'troll' ác ý trên mạng gây tổn thương tinh thần sâu sắc cho bạn bè.",
  },
  {
    id: 'hs-04',
    bank: 'Học sinh',
    number: 4,
    topic: 'Nhận diện lừa đảo trực tuyến (4C)',
    prompt:
      "Dấu hiệu nào dưới đây là biểu hiện điển hình của một lời mời chào 'Bẫy lừa đảo việc làm trực tuyến' nhắm vào học sinh, sinh viên?",
    options: [
      {
        id: 'A',
        text: 'Yêu cầu đến phỏng vấn trực tiếp tại trụ sở công ty có mã số thuế rõ ràng.',
      },
      {
        id: 'B',
        text: "Công việc ghi 'Việc nhẹ lương cao, ngồi nhà gõ văn bản kiếm 500k/ngày, nạp tiền đặt cọc làm nhiệm vụ nhận hoa hồng'.",
      },
      { id: 'C', text: 'Yêu cầu có hồ sơ lý lịch rõ ràng và bằng tốt nghiệp THPT.' },
      { id: 'D', text: 'Được giới thiệu thông qua Trung tâm Dịch vụ việc làm của Tỉnh đoàn.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Các chiêu trò 'việc nhẹ lương cao', 'xem video tăng tương tác', 'làm cộng tác viên Shopee/Lazada nạp tiền làm nhiệm vụ nhận hoa hồng' là cạm bẫy lừa đảo tài chính điển hình (Contract Risk). Kẻ xấu sẽ cho nhận hoa hồng vài lần đầu số tiền nhỏ rồi dụ nạp số tiền lớn và chiếm đoạt toàn bộ.",
  },
  {
    id: 'hs-05',
    bank: 'Học sinh',
    number: 5,
    topic: 'Nhận diện lừa đảo & Deepfake',
    prompt:
      "Một tài khoản Zalo của người thân (anh/chị/bạn bè) bất ngờ nhắn tin: 'Tao đang đi viện cần tiền gấp, chuyển khoản vào số tài khoản này 1 triệu lát tao trả'. Em nên làm gì ĐẦU TIÊN?",
    options: [
      { id: 'A', text: 'Chuyển tiền ngay lập tức vì sợ bạn mình gặp nguy hiểm.' },
      {
        id: 'B',
        text: 'Gọi điện thoại trực tiếp bằng số di động thông thường hoặc gặp mặt trực tiếp để xác nhận danh tính trước khi thực hiện bất kỳ giao dịch nào.',
      },
      { id: 'C', text: 'Chụp ảnh màn hình đăng lên trang cá nhân hỏi xem ai có tiền không.' },
      { id: 'D', text: 'Gửi mã thẻ cào điện thoại cho tài khoản đó.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Kẻ xấu thường xuyên chiếm đoạt tài khoản (hack nick) hoặc dùng công nghệ Deepfake giọng nói để mạo danh vay mượn tiền khẩn cấp. Nguyên tắc vàng là: Tuyệt đối không chuyển tiền chỉ dựa trên tin nhắn mạng xã hội; phải xác thực bằng cách gọi điện thoại truyền thống (voice call trực tiếp qua số viễn thông).',
  },
  {
    id: 'hs-06',
    bank: 'Học sinh',
    number: 6,
    topic: 'Bảo mật tài khoản & an toàn số',
    prompt:
      'Để bảo vệ tài khoản mạng xã hội (Facebook, Gmail, Zalo) của mình an toàn nhất trước nguy cơ bị đánh cắp, biện pháp quan trọng hàng đầu là gì?',
    options: [
      { id: 'A', text: "Đặt mật khẩu là '123456' hoặc đúng ngày tháng năm sinh cho dễ nhớ." },
      {
        id: 'B',
        text: 'Sử dụng chung một mật khẩu duy nhất cho tất cả các tài khoản từ game, mạng xã hội đến ngân hàng.',
      },
      {
        id: 'C',
        text: 'Đặt mật khẩu mạnh (chữ hoa, chữ thường, số, ký tự đặc biệt) và kích hoạt tính năng Xác thực 2 bước (2FA).',
      },
      { id: 'D', text: 'Lưu mật khẩu vào mục ghi chú công khai trên trang cá nhân.' },
    ],
    correctOptionId: 'C',
    explanation:
      'Xác thực 2 yếu tố (2FA - Two-Factor Authentication) tạo ra lớp bảo vệ thứ hai. Dù kẻ xấu có đánh cắp được mật khẩu thì vẫn không thể đăng nhập nếu không có mã xác thực gửi về điện thoại hoặc ứng dụng xác thực của chính chủ.',
  },
  {
    id: 'hs-07',
    bank: 'Học sinh',
    number: 7,
    topic: 'Bảo mật tài khoản & an toàn số',
    prompt:
      'Mã OTP (One-Time Password) gửi về tin nhắn điện thoại dùng để làm gì và em có được chia sẻ cho người khác không?',
    options: [
      { id: 'A', text: 'Là mã trúng thưởng, có thể chia sẻ cho bất kỳ ai hỏi trên Facebook.' },
      {
        id: 'B',
        text: 'Là mật khẩu xác thực một lần để thực hiện giao dịch tài chính hoặc đăng nhập; tuyệt đối KHÔNG cung cấp cho bất kỳ ai, kể cả người tự xưng là nhân viên ngân hàng hay công an.',
      },
      { id: 'C', text: 'Có thể cung cấp khi người khác hứa tặng quà game miễn phí.' },
      { id: 'D', text: 'Được đăng công khai lên mạng để khoe mã đẹp.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Mã OTP tương đương với chìa khóa két sắt cuối cùng. Nhân viên ngân hàng, công an hay bất kỳ tổ chức uy tín nào KHÔNG BAO GIỜ yêu cầu khách hàng cung cấp mã OTP. Cung cấp OTP đồng nghĩa với việc giao toàn bộ quyền kiểm soát tài khoản và tiền cho kẻ lừa đảo.',
  },
  {
    id: 'hs-08',
    bank: 'Học sinh',
    number: 8,
    topic: 'Nhận diện nguy cơ 4C',
    prompt:
      "Tình huống nào sau đây thuộc nhóm nguy cơ 'Contact' (Tiếp xúc tiêu cực / dụ dỗ trực tuyến)?",
    options: [
      { id: 'A', text: 'Máy tính bị chậm do mở quá nhiều cửa sổ phần mềm Word.' },
      {
        id: 'B',
        text: 'Một người lạ trên mạng kết bạn, thường xuyên khen ngợi ngoại hình, tặng quà/nạp thẻ game, sau đó gạ gẫm gửi ảnh nhạy cảm hoặc rủ đi chơi riêng ở nơi vắng.',
      },
      { id: 'C', text: 'Đọc một bài thơ của tác giả Nguyễn Du trên thư viện số.' },
      { id: 'D', text: 'Tra cứu điểm thi thử tốt nghiệp THPT trên cổng thông tin của Sở GDĐT.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Đây là hành vi 'chải chuốt' trực tuyến (online grooming) - kẻ xấu tiếp cận, xây dựng niềm tin giả tạo với trẻ vị thành niên để dần dần dụ dỗ, tống tiền hoặc xâm hại tình dục. Học sinh cần lập tức dừng tương tác và báo cho người lớn khi gặp dấu hiệu này.",
  },
  {
    id: 'hs-09',
    bank: 'Học sinh',
    number: 9,
    topic: 'Quy trình tự bảo vệ & xử lý sự cố',
    prompt:
      'Nếu vô tình em hoặc bạn em bị kẻ xấu lừa gửi ảnh riêng tư nhạy cảm và hiện đang bị đe dọa tống tiền hoặc ép làm theo yêu cầu, hành động đúng đắn và an toàn nhất là gì?',
    options: [
      {
        id: 'A',
        text: 'Hoảng sợ chuyển tiền và gửi thêm ảnh mới theo đúng yêu cầu của kẻ xấu để mong được tha.',
      },
      {
        id: 'B',
        text: 'Dừng mọi tương tác, tuyệt đối không gửi thêm ảnh hay tiền, chụp ảnh màn hình lưu bằng chứng và báo ngay cho cha mẹ, thầy cô để được bảo vệ.',
      },
      { id: 'C', text: 'Uống thuốc tự tử hoặc bỏ nhà đi để trốn tránh thực tế.' },
      { id: 'D', text: 'Rủ bạn bè mang hung khí đi tìm kẻ xấu để trả thù.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Kẻ tống tiền sẽ không bao giờ dừng lại nếu nạn nhân đáp ứng yêu cầu. Càng gửi tiền/ảnh thì càng bị khống chế nặng nề hơn. Cách duy nhất để chấm dứt là: Dừng tương tác, không đáp ứng yêu cầu, lưu bằng chứng và tìm kiếm sự bảo vệ từ người lớn (cha mẹ, thầy cô, công an).',
  },
  {
    id: 'hs-10',
    bank: 'Học sinh',
    number: 10,
    topic: 'Quy trình tự bảo vệ & hỗ trợ tâm lý',
    prompt:
      'Khi một học sinh gặp rắc rối, bị đe dọa hoặc bị lừa gạt trên mạng, thông điệp chuẩn xác mà các chuyên gia tâm lý và thầy cô muốn nhắn gửi tới em là gì?',
    options: [
      { id: 'A', text: "'Tất cả là do em hư hỏng, em tự làm thì em tự chịu trách nhiệm'." },
      {
        id: 'B',
        text: "'Khi em gặp sự cố, đó không phải lỗi của em! Em luôn có quyền được lắng nghe, bảo vệ và nhà trường luôn đồng hành cùng em'.",
      },
      { id: 'C', text: "'Nếu để thầy cô biết thì em chắc chắn sẽ bị đuổi học'." },
      { id: 'D', text: "'Hãy im lặng tuyệt đối vì nếu nói ra danh dự gia đình em sẽ bị hủy hoại'." },
    ],
    correctOptionId: 'B',
    explanation:
      "Tài liệu tập huấn Bộ GDĐT quán triệt nguyên tắc không phán xét, không đổ lỗi cho nạn nhân ('victim-blaming'). Học sinh là nạn nhân của tội phạm công nghệ cao và luôn xứng đáng nhận được sự yêu thương, bảo vệ kịp thời từ gia đình và nhà trường.",
  },
  {
    id: 'hs-11',
    bank: 'Học sinh',
    number: 11,
    topic: 'Quy tắc 5 bước tự bảo vệ',
    prompt:
      "Thứ tự đúng của 'Quy tắc 5 bước tự bảo vệ' khi gặp sự cố, bị quấy rối trên không gian mạng là gì?",
    options: [
      {
        id: 'A',
        text: 'DỪNG (Stop) → CHẶN (Block) → LƯU (Save) → BÁO (Report) → KỂ (Tell).',
      },
      { id: 'B', text: 'CHẶN → XÓA → GIẤU → BỎ QUA → ĐỔI MÁY.' },
      { id: 'C', text: 'KỂ → TRẢ THÙ → LƯU → DỪNG → BỎ HỌC.' },
      { id: 'D', text: 'BÁO CÔNG AN → ĐĂNG FACEBOOK → CHỬI LẠI → XÓA ẢNH → CHẶN.' },
    ],
    correctOptionId: 'A',
    explanation:
      'Quy tắc 5 bước tự bảo vệ chuẩn mực: (1) Dừng tương tác ngay lập tức; (2) Chặn tài khoản quấy rối; (3) Lưu giữ tin nhắn, hình ảnh làm bằng chứng; (4) Báo cáo vi phạm cho nền tảng mạng xã hội; (5) Kể lại câu chuyện cho cha mẹ, thầy cô hoặc chuyên gia tư vấn.',
  },
  {
    id: 'hs-12',
    bank: 'Học sinh',
    number: 12,
    topic: 'Kênh hỗ trợ khẩn cấp',
    prompt:
      'Số điện thoại Tổng đài Quốc gia Bảo vệ Trẻ em tại Việt Nam hoạt động 24/7 và hoàn toàn miễn phí cước gọi là số nào?',
    options: [
      { id: 'A', text: '111.' },
      { id: 'B', text: '113.' },
      { id: 'C', text: '115.' },
      { id: 'D', text: '1080.' },
    ],
    correctOptionId: 'A',
    explanation:
      'Tổng đài 111 là đường dây nóng quốc gia bảo vệ trẻ em, tiếp nhận mọi thông tin tố giác hành vi bạo lực, xâm hại trẻ em và học sinh, cung cấp tư vấn tâm lý miễn phí 24/7.',
  },
  {
    id: 'hs-13',
    bank: 'Học sinh',
    number: 13,
    topic: 'Văn hóa số văn minh',
    prompt:
      "Khi thấy bạn mình bị một nhóm học sinh khác lập nhóm chat kín để nói xấu, cô lập và chế ảnh bôi nhọ, hành động thể hiện 'Văn hóa số văn minh' của em là gì?",
    options: [
      { id: 'A', text: 'Rời nhóm trong im lặng và vờ như không biết chuyện gì để không bị ghét lây.' },
      { id: 'B', text: 'Tham gia hùa theo để mua vui và trêu chọc bạn.' },
      {
        id: 'C',
        text: 'Lên tiếng không đồng tình với hành vi bắt nạt, âm thầm động viên bạn và báo cho Giáo viên chủ nhiệm/Phòng Tư vấn học đường can thiệp.',
      },
      { id: 'D', text: 'Tải các hình ảnh đó về đăng lên trang cá nhân để nhiều người biết.' },
    ],
    correctOptionId: 'C',
    explanation:
      'Sự thờ ơ của đám đông là mảnh đất màu mỡ cho hành vi bắt nạt mạng (cyberbullying) phát triển. Người dùng mạng có văn hóa số sẽ dũng cảm lên tiếng bảo vệ lẽ phải, không hùa theo cái xấu và chủ động kết nối với thầy cô để hỗ trợ nạn nhân.',
  },
  {
    id: 'hs-14',
    bank: 'Học sinh',
    number: 14,
    topic: 'Nhận diện nguy cơ 4C',
    prompt:
      "Tại sao việc tham gia các 'Thử thách nguy hiểm' (challenges) lan truyền trên mạng xã hội TikTok lại tiềm ẩn rủi ro nghiêm trọng đối với học sinh?",
    options: [
      { id: 'A', text: 'Vì các thử thách đó quá dễ, không thể hiện được cá tính bản thân.' },
      {
        id: 'B',
        text: 'Vì nhiều thử thách kích động hành vi nguy hiểm (nghẹt thở, nhảy từ trên cao, dùng thuốc quá liều), đe dọa trực tiếp tính mạng và sức khỏe.',
      },
      { id: 'C', text: 'Vì video tham gia thử thách sẽ bị xóa khỏi mạng xã hội sau 24 giờ.' },
      { id: 'D', text: 'Vì thử thách chỉ dành cho người lớn tuổi tham gia.' },
    ],
    correctOptionId: 'B',
    explanation:
      'Nhiều trào lưu độc hại (như thử thách nghẹt thở - blackout challenge, nhảy cầu thang...) đã cướp đi sinh mạng của nhiều thanh thiếu niên trên thế giới. Học sinh THPT cần tư duy phản biện để nhận diện và tẩy chay các trào lưu nguy hiểm này.',
  },
  {
    id: 'hs-15',
    bank: 'Học sinh',
    number: 15,
    topic: 'Phòng chống lừa đảo trực tuyến',
    prompt:
      "Một người tự xưng là cán bộ công an/viện kiểm sát gọi điện thông báo: 'Số điện thoại của em liên quan đến đường dây buôn ma túy, yêu cầu em giữ bí mật tuyệt đối với cha mẹ và chuyển tiền vào tài khoản an toàn để điều tra'. Em phải làm gì?",
    options: [
      { id: 'A', text: 'Quá sợ hãi nên lập tức lấy trộm tiền của cha mẹ đi chuyển khoản theo yêu cầu.' },
      {
        id: 'B',
        text: "Cúp máy ngay lập tức, không làm theo bất kỳ hướng dẫn nào và báo ngay cho cha mẹ hoặc công an xã/phường vì đây là thủ đoạn lừa đảo 'Bắt cóc trực tuyến / Đe dọa tư pháp'.",
      },
      {
        id: 'C',
        text: 'Cung cấp toàn bộ thông tin căn cước công dân và mật khẩu tài khoản ngân hàng của gia đình.',
      },
      { id: 'D', text: 'Trốn vào nhà nghỉ cách ly theo hướng dẫn của kẻ gọi điện.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Cơ quan Công an, Viện kiểm sát KHÔNG BAO GIỜ làm việc qua điện thoại yêu cầu chuyển tiền. Đây là thủ đoạn lừa đảo thao túng tâm lý 'Bắt cóc trực tuyến' nhằm cô lập học sinh với gia đình để tống tiền. Học sinh cần cúp máy ngay và báo cho cha mẹ.",
  },
  {
    id: 'hs-16',
    bank: 'Học sinh',
    number: 16,
    topic: 'Bảo mật & an toàn số',
    prompt:
      'Khi sử dụng mạng Wi-Fi công cộng không có mật khẩu tại quán nước hoặc trung tâm thương mại, em nên hạn chế thực hiện hành vi nào sau đây để tránh bị đánh cắp thông tin?',
    options: [
      { id: 'A', text: 'Đọc tin tức bóng đá trên báo điện tử VnExpress.' },
      {
        id: 'B',
        text: 'Đăng nhập ứng dụng tài khoản ngân hàng, ví điện tử hoặc thực hiện các giao dịch chuyển tiền trực tuyến.',
      },
      { id: 'C', text: 'Xem thời tiết hôm nay.' },
      { id: 'D', text: 'Tra cứu từ điển tiếng Anh trực tuyến.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Mạng Wi-Fi công cộng không được mã hóa là môi trường rất dễ bị tin tặc tấn công theo phương thức 'Man-in-the-middle' (tấn công xen giữa) để đánh cắp tên đăng nhập, mật khẩu và dữ liệu tài chính ngân hàng.",
  },
  {
    id: 'hs-17',
    bank: 'Học sinh',
    number: 17,
    topic: 'Bảo vệ dữ liệu cá nhân (Điều 24)',
    prompt:
      "Theo quy định về quyền bảo vệ dữ liệu cá nhân, học sinh có 'Quyền được rút lại sự đồng ý hoặc yêu cầu gỡ bỏ thông tin' (Quyền được quên) khi nào?",
    options: [
      {
        id: 'A',
        text: 'Học sinh hoàn toàn có quyền yêu cầu người khác hoặc nền tảng mạng xã hội gỡ bỏ hình ảnh, thông tin cá nhân của mình khi không còn đồng ý công khai.',
      },
      {
        id: 'B',
        text: 'Không có quyền gỡ bỏ, một khi đã đăng lên mạng thì thuộc quyền sở hữu của tất cả mọi người.',
      },
      { id: 'C', text: 'Chỉ được yêu cầu gỡ bỏ nếu đóng một khoản tiền phạt cho nền tảng mạng.' },
      { id: 'D', text: 'Phải đợi đến năm 50 tuổi mới được yêu cầu gỡ bỏ bài đăng thời học sinh.' },
    ],
    correctOptionId: 'A',
    explanation:
      'Điều 24 Luật Bảo vệ dữ liệu cá nhân quy định rõ quyền của chủ thể dữ liệu (bao gồm trẻ em và người giám hộ): Có quyền rút lại sự đồng ý và yêu cầu bên kiểm soát dữ liệu xóa, gỡ bỏ thông tin đời sống riêng tư của mình khỏi không gian mạng.',
  },
  {
    id: 'hs-18',
    bank: 'Học sinh',
    number: 18,
    topic: 'Phản biện tin giả & đọc ngang',
    prompt:
      "Kỹ thuật kiểm chứng thông tin 'Đọc ngang' (Lateral Reading) mà học sinh nên thực hành khi tiếp nhận một tin tức lạ trên mạng có nghĩa là gì?",
    options: [
      { id: 'A', text: 'Đọc lướt qua một lượt từ trái sang phải thật nhanh rồi bỏ qua.' },
      {
        id: 'B',
        text: 'Mở nhiều thẻ (tab) trình duyệt mới để tra cứu thông tin về tác giả, tổ chức đăng tin và đối chiếu nội dung đó trên các cơ quan báo chí chính thống uy tín.',
      },
      { id: 'C', text: 'Chỉ chăm chú đọc từ trên xuống dưới trên một trang web duy nhất đó.' },
      { id: 'D', text: 'Xoay ngang màn hình điện thoại khi đọc tin tức.' },
    ],
    correctOptionId: 'B',
    explanation:
      "'Đọc ngang' (Lateral Reading) là kỹ năng cốt lõi của các chuyên gia kiểm chứng sự thật: Thay vì chỉ đọc chìm sâu trong trang web đáng ngờ, ta mở các tab mới để kiểm tra xem các nguồn tin báo chí uy tín nói gì về tác giả và nội dung của sự kiện đó.",
  },
  {
    id: 'hs-19',
    bank: 'Học sinh',
    number: 19,
    topic: 'Công nghệ AI & phòng chống Deepfake',
    prompt:
      'Để ứng phó an toàn trước công nghệ trí tuệ nhân tạo (AI) tạo sinh có khả năng ghép mặt và bắt chước giọng nói, học sinh nên hạn chế điều gì trên trang cá nhân mạng xã hội?',
    options: [
      { id: 'A', text: 'Hạn chế đăng tải bài thơ do mình tự sáng tác.' },
      {
        id: 'B',
        text: "Hạn chế đăng công khai quá nhiều hình ảnh chân dung chụp cận cảnh rõ nét và các đoạn ghi âm giọng nói rõ ràng của bản thân và người thân ở chế độ 'Công khai' (Public).",
      },
      { id: 'C', text: 'Hạn chế kết bạn với thầy cô giáo chủ nhiệm.' },
      { id: 'D', text: 'Hạn chế chia sẻ các kiến thức học tập bổ ích.' },
    ],
    correctOptionId: 'B',
    explanation:
      "Kẻ xấu sử dụng ảnh chụp góc mặt rõ nét và các đoạn video/ghi âm giọng nói công khai để 'huấn luyện' các mô hình AI tạo sinh (Deepfake) giả mạo. Việc cài đặt chế độ bạn bè riêng tư giúp giảm thiểu đáng kể nguy cơ bị lấy cắp dữ liệu sinh trắc học này.",
  },
  {
    id: 'hs-20',
    bank: 'Học sinh',
    number: 20,
    topic: 'Kênh hỗ trợ tại Trường THPT Tân Lược',
    prompt:
      'Tại Trường THPT Tân Lược, địa chỉ trực tiếp nào là nơi học sinh có thể hoàn toàn yên tâm tìm đến để chia sẻ tâm sự, nhận hỗ trợ tâm lý và tháo gỡ rắc rối trên không gian mạng trong sự bảo mật?',
    options: [
      {
        id: 'A',
        text: 'Phòng Tư vấn học đường (Tổ tư vấn tâm lý học sinh) và Thầy Cô giáo chủ nhiệm.',
      },
      { id: 'B', text: 'Phòng Bảo vệ trường.' },
      { id: 'C', text: 'Khu vực nhà xe học sinh.' },
      { id: 'D', text: 'Quán trà sữa trước cổng trường.' },
    ],
    correctOptionId: 'A',
    explanation:
      'Phòng Tư vấn học đường và Thầy Cô giáo chủ nhiệm là điểm tựa an toàn, có chuyên môn và trách nhiệm bảo mật thông tin, luôn sẵn sàng lắng nghe, hỗ trợ và đồng hành cùng học sinh vượt qua mọi khủng hoảng tâm lý và sự cố trên môi trường số.',
  },
];

export function getQuestionsByGroup(group: TargetGroup): BankQuestion[] {
  return group === 'CBQL/GV/NV' ? STAFF_QUESTIONS : STUDENT_QUESTIONS;
}
