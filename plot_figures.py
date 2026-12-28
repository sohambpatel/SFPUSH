import json, matplotlib as mpl, matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Rectangle
mpl.rcParams.update({'font.family':'Liberation Sans','font.size':8.5,'pdf.fonttype':42,'axes.spines.top':False,'axes.spines.right':False,'axes.edgecolor':'#8a8984','text.color':'#0b0b0b','axes.labelcolor':'#0b0b0b','xtick.color':'#52514e','ytick.color':'#52514e','axes.linewidth':.7})
D=json.load(open('results.json')); O='./'
C=['#257de0','#f47230','#00b894','#f2a600']
def save(f,n):
    f.savefig(O+n+'.pdf',bbox_inches='tight',pad_inches=.03); f.savefig(O+n+'.png',dpi=600,bbox_inches='tight',pad_inches=.03); plt.close(f)
def box(ax,x,y,w,h,t,sub=None,fc='#f3f2ee',ec='#52514e',fs=8.5):
    ax.add_patch(FancyBboxPatch((x,y),w,h,boxstyle='round,pad=0,rounding_size=.08',fc=fc,ec=ec,lw=.9))
    ax.text(x+w/2,y+h/2+(.17 if sub else 0)+(.07*(sub.count('\n')) if sub else 0),t,ha='center',va='center',fontsize=fs,weight='bold')
    if sub: ax.text(x+w/2,y+h/2-.15,sub,ha='center',va='center',fontsize=7.2,color='#52514e',linespacing=1.25)
def arr(ax,a,b,c='#0b0b0b',ls='-',lw=1.1): ax.annotate('',b,a,arrowprops=dict(arrowstyle='-|>',color=c,lw=lw,ls=ls,shrinkA=0,shrinkB=0,mutation_scale=9))
# Fig 3
R=D['faults']; f,ax=plt.subplots(figsize=(5.6,3.1)); lab={'P0':'P0  server key, no retry','P1':'P1  server key, blind retry','P2':'P2  server key, pull first','P3':'P3  caller key, retry'}
mk=['o','s','^','D']
for i,p in enumerate(['P0','P1','P2','P3']):
    r=[x for x in R if x['pol']==p]; X=[100*x['p'] for x in r]
    ax.errorbar(X,[x['div'] for x in r],yerr=[x['div_ci'] for x in r],color=C[i],lw=1.8,marker=mk[i],ms=5.5,mec='white',mew=.8,capsize=2,elinewidth=.9,label=lab[p],zorder=3+i,ls='-' if i!=3 else (0,(3,2)))
ax.set_xlabel('Exchanges lost without a response (%)'); ax.set_ylabel('Divergent absence records (%)'); ax.set_xticks([0,1,2,5,10,20]); ax.set_xticklabels(['0','','2','5','10','20']); ax.set_yticks([0,5,10,15,20]); ax.set_ylim(-.4,22); ax.set_xlim(-.4,21.8); ax.grid(axis='y',color='#e1e0d9',lw=.6); ax.set_axisbelow(True)
ax.text(20.35,20.4,'P0',va='center'); ax.text(20.35,11.4,'P1',va='center'); ax.text(20.35,.95,'P2, P3',va='bottom',fontsize=8); ax.legend(frameon=False,loc='upper left',fontsize=8,handlelength=2.4); save(f,'Figure_3')
# Fig 4
Z=D['dates']; nm=["St John's",'Toronto','Vancouver','London','Kolkata','Sydney']; f,ax=plt.subplots(figsize=(5.6,2.9)); import numpy as np
x=np.arange(6); a=[100*z['midnight']/z['n'] for z in Z]; b=[100*z['wall']/z['nw'] for z in Z]
for off,v,c,l in((-.19,a,C[0],'Local midnight'),(.19,b,C[1],'Local clock time at submission')):
    ax.bar(x+off,v,.35,color=c,label=l,zorder=3)
    for i,y in enumerate(v): ax.text(x[i]+off,y+1.5,f'{y:.0f}' if y in(0,100) else f'{y:.1f}',ha='center',fontsize=7.4,color='#52514e')
ax.set_xticks(x); ax.set_xticklabels(nm); ax.tick_params(axis='x',length=0); ax.set_ylabel('Dates stored on the wrong day (%)'); ax.set_ylim(0,112); ax.grid(axis='y',color='#e1e0d9',lw=.6); ax.legend(frameon=False,loc='upper left',fontsize=8); save(f,'Figure_4')
