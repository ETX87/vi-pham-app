import { useEffect, useState } from "react";
import { RefreshCw, ExternalLink } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { CaseLookupCache, CaseLookupLichHen, CaseLookupPreview } from "../types";

function formatTien(v: number | null): string {
  return v == null ? "—" : v.toLocaleString("vi-VN") + " đ";
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="kv-item">
      <div className="kv-label">{label}</div>
      <div className="kv-value">{value}</div>
    </div>
  );
}

interface FieldDef {
  label: string;
  value: string | null | undefined;
}

// 1 khoi = 1 nhom field lien quan (goi y nhom trong UI_SPEC.md muc 4.3) - AN CA KHOI (khong chi tung
// o) neu khong co field nao trong nhom co gia tri, tranh hien tieu de khoi troi mot minh.
function FieldGroup({ title, fields }: { title: string; fields: FieldDef[] }) {
  const visible = fields.filter((f) => !!f.value);
  if (visible.length === 0) return null;
  return (
    <div className="kv-group">
      <div className="kv-group-title">{title}</div>
      <div className="kv-grid">
        {visible.map((f) => (
          <Field key={f.label} label={f.label} value={f.value} />
        ))}
      </div>
    </div>
  );
}

// "Lich su hen lich" (them 02/12/2026) - log cac lan KTV / KH hen lich tren Odoo de KTV doi chieu khi giai trinh:
// tao luc may gio, hen luc may gio, ly do (KTV hen / KH hen lai lich) + ghi chu. Lan dang hieu luc (active) to xanh.
const TT_MAU: Record<string, { bg: string; fg: string }> = {
  active: { bg: "#e2f6e7", fg: "#1d8a3c" },
  moved: { bg: "#fff1dc", fg: "#9c4f00" },
  cancelled: { bg: "#ffe7e5", fg: "#d70015" },
};

function fmtGio(s: string | null): string {
  if (!s) return "—";
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[4]}:${m[5]} ${m[3]}/${m[2]}/${m[1]}` : s;
}

function Pill({ text, bg, fg }: { text: string; bg: string; fg: string }) {
  return (
    <span style={{ background: bg, color: fg, borderRadius: 999, padding: "2px 9px", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>{text}</span>
  );
}

function LichSuHenLich({ items }: { items: CaseLookupLichHen[] }) {
  return (
    <div className="giai-trinh-box">
      <div className="section-title" style={{ marginTop: 0 }}>
        Lịch sử hẹn lịch ({items.length} lần)
      </div>
      {items.map((h, i) => {
        const mau = (h.trang_thai && TT_MAU[h.trang_thai]) || { bg: "rgba(0,0,0,.05)", fg: "#3a3a3c" };
        const laKh = h.nguoi_hen_lich === "customer";
        return (
          <div
            key={`${h.stt}-${i}`}
            className="card"
            style={{ marginBottom: 8, borderLeft: `3px solid ${h.trang_thai === "active" ? "#2fb350" : "#d2d2d7"}` }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <strong style={{ fontSize: 14 }}>Lần {i + 1}</strong>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {h.ly_do && <Pill text={h.ly_do} bg={laKh ? "#f5ebfc" : "#e8f1fc"} fg={laKh ? "#8240a8" : "#0071e3"} />}
                {h.trang_thai_label && <Pill text={h.trang_thai_label} bg={mau.bg} fg={mau.fg} />}
              </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
              <div>
                <div className="kv-label">Tạo lịch lúc</div>
                <div className="kv-value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtGio(h.ngay_tao)}</div>
              </div>
              <div>
                <div className="kv-label">Hẹn lúc</div>
                <div className="kv-value" style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{fmtGio(h.thoi_gian_hen)}</div>
              </div>
            </div>
            <div style={{ fontSize: 13, marginTop: 6, color: h.ghi_chu ? "#1d1d1f" : "#86868b" }}>
              <span className="kv-label" style={{ display: "inline" }}>Ghi chú: </span>
              {h.ghi_chu || "(không có ghi chú)"}
            </div>
            {h.anh_bang_chung.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                {h.anh_bang_chung.map((u, k) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
                    <ExternalLink size={12} /> Ảnh bằng chứng {k + 1}
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Man tra cuu thong tin GOC cua case tu DVBH (GET /api/partner/case-lookup, PARTNER_API_GUIDE.md muc
// 1-7) - tu dong xin du lieu lan dau khi mo 1 vi pham co case_id, sau do chi doc cache tru khi nguoi
// dung bam "Dong bo" (co rate-limit 2 lop, xem backend lib/caseLookupCache.ts).
export function CaseLookupPanel({ viPhamId }: { viPhamId: string }) {
  const [data, setData] = useState<CaseLookupCache | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function sync(silent: boolean) {
    setSyncing(true);
    if (!silent) setMessage(null);
    try {
      const res = await api.post<{ cached: CaseLookupCache }>(`/giai-trinh/vi-pham/${viPhamId}/case-lookup/sync`);
      setData(res.cached);
      setMessage(null);
    } catch (err) {
      if (silent) return;
      if (err instanceof ApiError && err.code === "RATE_LIMITED") {
        const retryAfterMs = typeof err.body?.retryAfterMs === "number" ? err.body.retryAfterMs : 5000;
        const reason = err.body?.reason;
        setMessage(
          reason === "SAME_CASE"
            ? `Case này vừa được đồng bộ gần đây - vui lòng chờ khoảng ${Math.ceil(retryAfterMs / 60000)} phút rồi thử lại.`
            : `Bạn đang gọi thông tin quá nhanh, vui lòng chờ ${Math.ceil(retryAfterMs / 1000)}s rồi thử lại.`,
        );
      } else {
        setMessage("Không thể lấy thông tin case từ DVBH lúc này - vui lòng thử lại sau.");
      }
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get<{ cached: CaseLookupCache | null }>(`/giai-trinh/vi-pham/${viPhamId}/case-lookup`)
      .then(async (res) => {
        if (cancelled) return;
        setData(res.cached);
        setLoading(false);
        if (!res.cached) await sync(true); // lan dau xem case nay - chua co cache, tu dong xin ve
        // Cache dong bo truoc 02/12/2026 chua co log hen lich (preview.lich_hen undefined) -> tu xin lai 1 lan (im lang).
        else if (res.cached.found && res.cached.preview && res.cached.preview.lich_hen === undefined) await sync(true);
      })
      .catch(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viPhamId]);

  if (loading) return <div className="loading-state">Đang tải thông tin case...</div>;

  const preview: CaseLookupPreview | null = data?.preview ?? null;

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div className="card-title" style={{ marginBottom: 0 }}>
          Thông tin case (DVBH)
        </div>
        <button className="btn btn-ghost btn-sm" disabled={syncing} onClick={() => sync(false)}>
          <RefreshCw size={14} className={syncing ? "spin" : ""} /> {syncing ? "Đang đồng bộ..." : "Đồng bộ"}
        </button>
      </div>
      {data && <div className="card-meta" style={{ marginBottom: 10 }}>Đã đồng bộ lúc: {data.fetchedAt}</div>}
      {message && <div className="alert alert-info">{message}</div>}

      {!data || !data.found || !preview ? (
        <div className="empty-state">{data && !data.found ? "Không tìm thấy case này bên DVBH." : "Chưa có dữ liệu."}</div>
      ) : (
        <>
          <FieldGroup
            title="KTV & khách hàng"
            fields={[
              { label: "KTV phụ trách", value: preview.ky_thuat_vien },
              { label: "Khách hàng", value: preview.khach_hang },
              { label: "Seri sản phẩm", value: preview.seri_san_pham },
              { label: "Khu vực", value: preview.khu_vuc },
              { label: "Tỉnh/thành", value: preview.tinh },
              { label: "Quận/huyện", value: preview.quan_huyen },
            ]}
          />
          <FieldGroup
            title="Sản phẩm & yêu cầu"
            fields={[
              { label: "Hãng", value: preview.hang },
              { label: "Sản phẩm bảo hành", value: preview.san_pham_bao_hanh },
              { label: "Nhóm sản phẩm", value: preview.nhom_san_pham },
              { label: "Mô tả lỗi", value: preview.mo_ta_loi },
              { label: "Nhóm yêu cầu", value: preview.nhom_yeu_cau },
              { label: "Loại yêu cầu", value: preview.loai_yeu_cau },
              { label: "Hình thức bảo hành", value: preview.hinh_thuc_bao_hanh },
              { label: "Ngày mua", value: preview.ngay_mua },
            ]}
          />
          <FieldGroup
            title="Tiến độ xử lý"
            fields={[
              { label: "Tiến độ hoàn thành", value: preview.tien_do_hoan_thanh },
              { label: "CSKH tiếp nhận", value: preview.thoi_gian_cskh_tiep_nhan },
              { label: "Hẹn xử lý", value: preview.thoi_gian_hen_xu_ly },
              { label: "Hoàn thành", value: preview.thoi_gian_hoan_thanh },
              { label: "Lý do quá hạn", value: preview.ly_do_qua_han },
              { label: "Đúng/trễ hạn", value: preview.dung_han },
              { label: "Nhóm xử lý 24h", value: preview.xu_ly_24h_bucket },
              { label: "Lý do hủy case", value: preview.ly_do_huy },
              { label: "Ngày import", value: preview.ngay_import },
              { label: "Cập nhật gần nhất", value: preview.ngay_cap_nhat_gan_nhat },
            ]}
          />
          <FieldGroup
            title="Nghiệp vụ / tổ chức"
            fields={[
              { label: "Đối tác", value: preview.doi_tac },
              { label: "Ngành hàng", value: preview.nganh },
              { label: "Loại ngành hàng", value: preview.loai_nganh },
              { label: "Nhóm khách hàng", value: preview.nhom_kh },
              { label: "Cách thức xử lý", value: preview.cach_thuc_xu_ly },
            ]}
          />
          <FieldGroup
            title="Định giá"
            fields={[
              { label: "Định giá sản phẩm", value: formatTien(preview.dt_san_pham) },
              { label: "Định giá linh kiện", value: formatTien(preview.dt_linh_kien) },
              { label: "Định giá dịch vụ", value: formatTien(preview.dt_dich_vu) },
            ]}
          />

          {preview.noi_dung_xu_ly && (
            <div style={{ marginTop: 10 }}>
              <div className="kv-label">Nội dung xử lý</div>
              <div style={{ fontSize: 14, marginTop: 2 }}>{preview.noi_dung_xu_ly}</div>
            </div>
          )}
          {preview.luu_y_loi_linh_kien && (
            <div style={{ marginTop: 10 }}>
              <div className="kv-label">Lưu ý lỗi linh kiện</div>
              <div style={{ fontSize: 14, marginTop: 2 }}>{preview.luu_y_loi_linh_kien}</div>
            </div>
          )}
          {(preview.link_hinh_anh?.length ?? 0) > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="kv-label" style={{ marginBottom: 6 }}>
                Ảnh báo cáo công việc (KTV đã upload)
              </div>
              <div className="photo-grid">
                {preview.link_hinh_anh.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="photo-thumb">
                    <img src={url} alt="Ảnh báo cáo" />
                  </a>
                ))}
              </div>
            </div>
          )}
          {preview.link_crm && (
            <a href={preview.link_crm} target="_blank" rel="noreferrer" className="btn btn-sm" style={{ marginTop: 10, display: "inline-flex", width: "auto" }}>
              <ExternalLink size={14} /> Xem case trên CRM
            </a>
          )}

          {(preview.lich_hen?.length ?? 0) > 0 && <LichSuHenLich items={preview.lich_hen!} />}

          {(data.giaiTrinh?.length ?? 0) > 0 && (
            <div className="giai-trinh-box">
              <div className="section-title" style={{ marginTop: 0 }}>
                Lịch sử giải trình chậm (case này)
              </div>
              {data.giaiTrinh.map((gt, i) => (
                <div key={i} className="card" style={{ marginBottom: 8 }}>
                  <div className="card-meta">
                    <span>{gt.ly_do_cham}</span>
                    <span>{gt.ngay_giai_trinh}</span>
                  </div>
                  {gt.noi_dung && <div style={{ fontSize: 13, marginTop: 4 }}>{gt.noi_dung}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
