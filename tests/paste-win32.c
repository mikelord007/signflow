// Linux-only stand-in for the Win32 calls used by the packaged --paste
// helper. The harness loads this in a temporary directory outside the app.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <uchar.h>

typedef struct { size_t size; char16_t text[64]; } Block;
static Block original = {sizeof(u"old"),u"old"}, newer = {sizeof(u"new"),u"new"};
static Block *content = &original;
static void *opened, *owner;
static unsigned sequence = 12, dirty, dispatched;
static int mode(const char *name) { return !strcmp(getenv("PASTE_CASE"),name); }
#define check(ok) do { if(!(ok)){ fprintf(stderr,"Failed at line %d after %u dispatches.\n",__LINE__,dispatched); _Exit(2); } } while(0)

void *GetForegroundWindow(void) { return (void*)88; }
unsigned GetWindowThreadProcessId(void *window,unsigned *pid) { *pid=99; return 3; }
short GetAsyncKeyState(int key) { return 0; }
void *CreateWindowEx(int ex,void *cls,void *name,int style,int x,int y,int w,int h,
                     void *parent,void *menu,void *instance,void *param) { return (void*)77; }
int OpenClipboard(void *window) {
    if(mode("busy"))return 0;
    opened=window;
    return 1;
}
int CloseClipboard(void) {
    // Windows can finalize synthesized formats when the writer closes.
    if(dirty)sequence++;
    dirty=0;
    opened=NULL;
    return 1;
}
int EmptyClipboard(void) { owner=opened; content=NULL; sequence++; dirty=1; return 1; }
void *GetClipboardOwner(void) { return owner; }
unsigned GetClipboardSequenceNumber(void) { return sequence; }
void *GetClipboardData(unsigned format) { return format==13?content:NULL; }
void *SetClipboardData(unsigned format,Block *block) {
    if(format==13)content=block;
    sequence++;
    dirty=1;
    return block;
}
unsigned RegisterClipboardFormat(void *name) { return 0xc001; }
void *GlobalAlloc(unsigned flags,size_t size) {
    Block *block=calloc(1,sizeof(Block));
    check(size<=sizeof(block->text));
    block->size=size;
    return block;
}
size_t GlobalSize(Block *block) { return block->size; }
void *GlobalLock(Block *block) { return block->text; }
int GlobalUnlock(void *block) { return 1; }
void *GlobalFree(void *block) { free(block); return NULL; }

typedef struct { uint32_t type,pad; uint16_t key,scan; uint32_t flags; char rest[24]; } Input;
unsigned SendInput(unsigned count,Input *events,int size) {
    check(!opened && !dispatched++ && size==sizeof(Input));
    if(mode("busy")){
        check(count==8);
        for(unsigned i=0;i<count;i++)
            check(events[i].type==1 && events[i].key==0 && events[i].scan==u"Yes."[i/2] &&
                  events[i].flags==(i%2?6:4));
    }else{
        check(count==4 && content && !memcmp(content->text,u"Yes.",sizeof(u"Yes.")));
        const int keys[]={17,86,86,17};
        for(unsigned i=0;i<count;i++)
            check(events[i].type==1 && events[i].key==keys[i] && events[i].flags==(i>=2?2:0));
        if(mode("copy")){ owner=(void*)66; sequence++; content=&newer; }
    }
    fprintf(stderr,"%s\n",mode("busy")?"typed":"paste");
    return mode("partial")?1:count;
}
int DestroyWindow(void *window) {
    check(content && !memcmp(content->text,mode("copy")?u"new":u"old",sizeof(u"old")));
    return 1;
}
