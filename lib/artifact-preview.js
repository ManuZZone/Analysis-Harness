export function isDashboardPreview(file){
 return file.kind==='dashboard'&&/\.html?$/i.test(file.path);
}
