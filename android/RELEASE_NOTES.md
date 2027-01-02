## Đồng bộ Widget & MediaSession cho Radio trực tiếp
- Cập nhật `MediaWidgetProvider` và `MediaService` để Widget màn hình chính theo đúng trạng thái phát Radio trực tiếp (LIVE): ẩn các nút Trước / Sau / Trộn bài / Lặp lại, ẩn thanh tiến trình và thời lượng, hiển thị nhãn `LIVE`, xóa ảnh bìa và hàng đợi nhạc cũ, đồng thời khôi phục đầy đủ giao diện khi quay lại phát nhạc.
- Bỏ qua lệnh Trước / Sau / Trộn bài / Lặp lại trên Widget khi đang ở chế độ Radio trực tiếp (chỉ giữ nút Phát / Tạm dừng).
- Chế độ Radio trực tiếp (LIVE) trong `MediaService`: notification và màn hình khóa hiển thị thông tin đài thay vì bài nhạc cũ, ẩn nút Trước / Sau và thanh tiến trình, chỉ giữ nút Phát / Tạm dừng.
