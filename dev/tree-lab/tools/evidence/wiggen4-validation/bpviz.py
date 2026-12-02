import json, sys
from PIL import Image, ImageDraw
import numpy as np
data=json.load(open(sys.argv[1])); ref=sys.argv[2]; out=sys.argv[3]
H=data['H']; S=620  # px per H
col={'trunk':(120,60,20),'mass':(150,80,30),'cord':(170,90,30),'limb':(40,90,170),'branch':(90,150,220),'root':(60,130,60),'buttress':(30,100,40),'dead':(150,150,150)}
def canvas(): return Image.new('RGBA',(int(1.1*S),int(1.08*S)),(255,255,255,255))
def draw(img,proj,alpha=255):
  d=ImageDraw.Draw(img,'RGBA'); ox=img.width/2; oy=img.height-0.04*S
  for p in sorted(data['paths'],key=lambda q:-max(q['r'])):
    c=col.get(p['kind'],(0,0,0))
    for i in range(len(p['p'])-1):
      a=proj(p['p'][i]); b=proj(p['p'][i+1]); w=max(1,int(2*p['r'][i]/H*S))
      d.line((ox+a[0]/H*S,oy-a[1]/H*S,ox+b[0]/H*S,oy-b[1]/H*S),fill=c+(110,),width=w)
  for p in data['paths']:
    for i in range(len(p['p'])-1):
      a=proj(p['p'][i]); b=proj(p['p'][i+1]); d.line((ox+a[0]/H*S,oy-a[1]/H*S,ox+b[0]/H*S,oy-b[1]/H*S),fill=(20,20,20,230),width=2)
  return img
# front over reference
im=Image.open(ref).convert('RGBA'); a=np.array(im)[:,:,3]>128; ys,xs=np.where(a); x0,y0,x1,y1=xs.min(),ys.min(),xs.max(),ys.max()
sc=S/(y1-y0); rim=im.resize((int(im.width*sc),int(im.height*sc))); base=canvas()
bg=Image.new('RGBA',base.size,(255,255,255,255)); cxr=(x0+x1)/2*sc
# align: reference bottom at canvas ground line, reference centre (bbox middle) at canvas centre
bg.alpha_composite(rim.copy().convert('RGBA'),(int(base.width/2-cxr),int(base.height-0.04*S-y1*sc)))
fade=Image.new('RGBA',base.size,(255,255,255,90)); bg.alpha_composite(fade)
front=draw(bg,lambda q:(q[0],q[1]),210)
side=draw(canvas(),lambda q:(-q[2],q[1]))
top=Image.new('RGBA',(int(1.1*S),int(1.1*S)),(255,255,255,255)); dd=ImageDraw.Draw(top)
ox=top.width/2; oz=top.height/2
for p in data['paths']:
  c=col.get(p['kind'],(0,0,0))
  for i in range(len(p['p'])-1):
    a=p['p'][i]; b=p['p'][i+1]; dd.line((ox+a[0]/H*S,oz-a[2]/H*S,ox+b[0]/H*S,oz-b[2]/H*S),fill=c,width=max(1,int(2*p['r'][i]/H*S)))
W=front.width; sheet=Image.new('RGB',(W*3+20,front.height+24),'white'); d=ImageDraw.Draw(sheet)
for k,(im2,lab) in enumerate([(front,'front (over the reference)'),(side,'side (from the right)'),(top,'top')]): sheet.paste(im2.convert('RGB'),(k*(W+10),24)); d.text((k*(W+10)+6,6),'blueprint · '+lab+' · brown trunk/cords, blue limbs, light blue secondaries, green roots/buttresses',fill='black')
sheet.save(out,quality=88)
