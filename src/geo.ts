export type GeoPlace = {id:number;name:string;category:string;address:string;latitude:number|null;longitude:number|null;notes:string;cardId:number|null;createdAt?:string};
export const GEO_CATEGORIES=["Casa","Trabalho","Saúde","Serviços","Comércio","Veículos","Espiritualidade","Viagem","Outro"] as const;
export function coordinatePair(lat:string,lon:string):{latitude:number|null;longitude:number|null}{
 const a=lat.trim(),b=lon.trim();if(!a&&!b)return {latitude:null,longitude:null};
 const re=/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;
 if(!re.test(a)||!re.test(b))throw Error("Informe latitude e longitude decimais juntas");
 const latitude=Number(a.replace(",",".")),longitude=Number(b.replace(",","."));
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)throw Error("Latitude: -90 a 90; longitude: -180 a 180");
 return {latitude,longitude};
}
export function googleMapsUrl(place:Pick<GeoPlace,"name"|"address"|"latitude"|"longitude">,action:"search"|"dir"){
 const destination=place.latitude!==null&&place.longitude!==null?`${place.latitude},${place.longitude}`:place.address.trim()||place.name.trim();
 if(!destination)throw Error("Local sem destino");
 const url=new URL(action==="dir"?"https://www.google.com/maps/dir/":"https://www.google.com/maps/search/");
 url.searchParams.set("api","1");url.searchParams.set(action==="dir"?"destination":"query",destination);
 if(url.href.length>2048)throw Error("Destino longo demais");
 return url.href;
}
export type GeoView={longitude:number;latitude:number;zoom:number};
export function projectGeo(lat:number,lon:number,v:GeoView,width:number,height:number){
 return {x:width/2+(lon-v.longitude)*width/360*v.zoom,y:height/2-(lat-v.latitude)*height/180*v.zoom};
}
export function unprojectGeo(x:number,y:number,v:GeoView,width:number,height:number){
 return {latitude:v.latitude-(y-height/2)/height*180/v.zoom,longitude:v.longitude+(x-width/2)/width*360/v.zoom};
}

// Export only mapped points; internal IDs and card links never leave the local file.
export function exportGeoJson(places:GeoPlace[]){
 const points=places.filter(p=>typeof p.latitude==="number"&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90&&typeof p.longitude==="number"&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180);
 return {type:"FeatureCollection" as const,features:points.map(p=>({type:"Feature" as const,geometry:{type:"Point" as const,coordinates:[p.longitude!,p.latitude!]},properties:{name:p.name,category:p.category,address:p.address,notes:p.notes}}))};
}
