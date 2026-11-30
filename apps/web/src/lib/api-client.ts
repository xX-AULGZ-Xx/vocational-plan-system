/**
 * Safe API response parser and client utilities.
 * Prevents "Unexpected token '<', '<!DOCTYPE '... is not valid JSON" errors
 * caused by Nginx, reverse proxies, or unhandled server crashes returning HTML.
 */

export async function parseJsonResponse<T = any>(
  res: Response,
  defaultErrorMsg = 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์'
): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return await res.json();
    } catch {
      // In case of broken JSON stream, fall through to text parsing
    }
  }

  const text = await res.text().catch(() => '');

  if (res.status === 413) {
    throw new Error('ไฟล์มีขนาดใหญ่เกินกว่าที่เซิร์ฟเวอร์อนุญาตให้อัปโหลด (ขนาดจำกัดไม่เกิน 80MB)');
  }
  if (res.status === 502 || res.status === 504) {
    throw new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ปลายทางได้ในขณะนี้ (Bad Gateway / Timeout)');
  }
  if (res.status === 404) {
    throw new Error('ไม่พบปลายทางบริการที่ร้องขอ (404 Not Found)');
  }
  if (res.status === 403) {
    throw new Error('คุณไม่มีสิทธิ์ในการดำเนินการนี้ (403 Forbidden)');
  }
  if (res.status === 401) {
    throw new Error('เซสชันการเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่ (401 Unauthorized)');
  }

  // If response is an HTML page (like Nginx default error or Express crash)
  if (text.includes('<!DOCTYPE') || text.includes('<html') || text.trim().startsWith('<')) {
    throw new Error(`${defaultErrorMsg} (เซิร์ฟเวอร์ตอบกลับรหัสสถานะ ${res.status})`);
  }

  throw new Error(text.trim() || `${defaultErrorMsg} (HTTP ${res.status})`);
}
