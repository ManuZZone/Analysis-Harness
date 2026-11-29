export default {
 output:'standalone',
 basePath:process.env.NEXT_PUBLIC_BASE_PATH||'',
 serverExternalPackages:['libpg-query'],
 devIndicators:false,
 async headers(){return [{source:'/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},{key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}]},{source:'/builder/:path*',headers:[{key:'Content-Security-Policy',value:"frame-src 'self'; frame-ancestors 'self'; object-src 'none'"}]}];}
};
