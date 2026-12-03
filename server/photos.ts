import { ApiError } from "./security.ts";
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export interface PhotoBytes { bytes: Buffer; contentType: string }
export function imageType(bytes: Buffer): string | undefined {
  if (bytes.length >= 24 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if (bytes.length >= 4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 && bytes.at(-2)===255 && bytes.at(-1)===217) return "image/jpeg";
  if (bytes.length >= 16 && bytes.toString("ascii",0,4)==="RIFF" && bytes.toString("ascii",8,12)==="WEBP") return "image/webp";
}
export function decodePhotoUpload(value: string): Buffer {
  if (!value || value.length > Math.ceil(MAX_PHOTO_BYTES/3)*4 || value.length%4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    throw new ApiError(400,"Bitte ein gültiges JPEG- oder PNG-Bild bis 2 MiB auswählen.");
  const bytes=Buffer.from(value,"base64"), type=imageType(bytes);
  if (bytes.length>MAX_PHOTO_BYTES || bytes.toString("base64")!==value || (type!=="image/jpeg"&&type!=="image/png"))
    throw new ApiError(400,"Bitte ein gültiges JPEG- oder PNG-Bild bis 2 MiB auswählen.");
  return bytes;
}
export async function fetchContactPhoto(value: string): Promise<PhotoBytes> {
  let url: URL;
  try { url=new URL(value); } catch { throw new ApiError(400,"Ungültige Fotoadresse."); }
  if(url.protocol!=="https:"||!url.hostname.endsWith(".googleusercontent.com")||url.port||url.username||url.password)
    throw new ApiError(400,"Diese Fotoadresse wird nicht unterstützt.");
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20_000)});
  const type=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if(!response.ok||!type||!["image/jpeg","image/png","image/webp"].includes(type)) throw new ApiError(502,"Das Kontaktfoto konnte nicht geladen werden.");
  const reader=response.body?.getReader();if(!reader)throw new ApiError(502,"Das Kontaktfoto ist leer.");
  let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>10*1024*1024)throw new ApiError(413,"Das Kontaktfoto ist zu groß.");chunks.push(value);}}
  finally{await reader.cancel();}
  const bytes=Buffer.concat(chunks);if(imageType(bytes)!==type)throw new ApiError(502,"Das Kontaktfoto hat ein ungültiges Bildformat.");
  return{bytes,contentType:type};
}
