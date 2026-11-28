export default {
 output:'standalone',
 basePath:process.env.NEXT_PUBLIC_BASE_PATH||'',
 serverExternalPackages:['libpg-query'],
 devIndicators:false,
 async headers(){return [{source:'/builder/:path*',headers:[{key:'Content-Security-Policy',value:"frame-src 'self'; frame-ancestors 'self'; object-src 'none'"}]}];}
};
