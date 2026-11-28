import {imageMime} from '../harness/image-mime.mjs';

export function mediaType(bytes, name) {
 const image=imageMime(bytes); if(image)return image;
 const sig=bytes.subarray(0,12).toString('latin1');
 if(sig.startsWith('%PDF-'))return 'application/pdf';
 if(sig.startsWith('RIFF')&&sig.slice(8)==='WAVE')return 'audio/wav';
 if(sig.startsWith('ID3')||(bytes[0]===255&&(bytes[1]&224)===224))return 'audio/mpeg';
 if(sig.startsWith('OggS'))return /\.ogv$/i.test(name)?'video/ogg':'audio/ogg';
 if(sig.slice(4,8)==='ftyp')return /\.m4a$/i.test(name)?'audio/mp4':'video/mp4';
 if(bytes[0]===26&&bytes.subarray(0,4).toString('hex')==='1a45dfa3')return 'video/webm';
 if(/\.svg$/i.test(name))return 'image/svg+xml';
 if(/\.html?$/i.test(name))return 'text/html';
 if(/\.(txt|md|markdown|csv|tsv|json|sql|xml|ya?ml|log|js|mjs|css|py)$/i.test(name))return 'text/plain';
 return 'application/octet-stream';
}
