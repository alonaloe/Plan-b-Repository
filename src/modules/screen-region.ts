// Coordinates are pixels of the displayed (possibly downscaled) capture, not desktop mouse coordinates.
export type ScreenRegion={x:number;y:number;width:number;height:number;sourceWidth:number;sourceHeight:number};
export type Point={x:number;y:number};
export function imagePoint(clientX:number,clientY:number,rect:{left:number;top:number;width:number;height:number},width:number,height:number):Point{
 if(!Number.isFinite(clientX)||!Number.isFinite(clientY)||!Number.isFinite(rect.left)||!Number.isFinite(rect.top)||!Number.isFinite(rect.width)||!Number.isFinite(rect.height)||rect.width<=0||rect.height<=0||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1)throw Error("Imagem indisponível");
 return {x:Math.round(Math.max(0,Math.min(width,(clientX-rect.left)/rect.width*width))),y:Math.round(Math.max(0,Math.min(height,(clientY-rect.top)/rect.height*height)))};
}
export function validRegion(r:ScreenRegion):boolean{
 return [r.x,r.y,r.width,r.height,r.sourceWidth,r.sourceHeight].every(Number.isSafeInteger)&&r.x>=0&&r.y>=0&&r.width>=1&&r.height>=1&&r.sourceWidth>=1&&r.sourceHeight>=1&&r.x+r.width<=r.sourceWidth&&r.y+r.height<=r.sourceHeight;
}
export function regionFromPoints(a:Point,b:Point,sourceWidth:number,sourceHeight:number):ScreenRegion|null{
 const r={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),sourceWidth,sourceHeight};
 return validRegion(r)?r:null;
}

// Convert native window-relative bounds into the downscaled captured image.
export function elementRegion(b:{x:number;y:number;width:number;height:number},nativeWidth:number,nativeHeight:number,imageWidth:number,imageHeight:number):ScreenRegion|null{
 if(!validRegion({...b,sourceWidth:nativeWidth,sourceHeight:nativeHeight})||![imageWidth,imageHeight].every(Number.isSafeInteger)||imageWidth<1||imageHeight<1||imageWidth>nativeWidth||imageHeight>nativeHeight||Math.max(imageWidth,imageHeight)>1920)return null;
 const x=Math.floor(b.x*imageWidth/nativeWidth),y=Math.floor(b.y*imageHeight/nativeHeight);
 const right=Math.ceil((b.x+b.width)*imageWidth/nativeWidth),bottom=Math.ceil((b.y+b.height)*imageHeight/nativeHeight);
 const r={x,y,width:right-x,height:bottom-y,sourceWidth:imageWidth,sourceHeight:imageHeight};
 return validRegion(r)?r:null;
}
