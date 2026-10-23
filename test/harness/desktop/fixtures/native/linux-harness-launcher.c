/* Rootless Linux namespace launcher. Native runtime acceptance is a separate gate. */
#ifndef __linux__
#include <stdio.h>
int main(void){fputs("UNSUPPORTED: Linux namespaces require a native Linux runtime\n",stderr);return 78;}
#else
#define _GNU_SOURCE
#include <sched.h>
#include <sys/mount.h>
#include <sys/wait.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <sys/stat.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <linux/capability.h>
#include <linux/securebits.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <linux/audit.h>
#include <net/if.h>
#include <stddef.h>
#include <signal.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_READS 16
#define STACK_BYTES (1024*1024)
struct binding{char *source;char *target;};
struct launch{char *root,*rootfs,*cwd;int reads;struct binding read[MAX_READS];char **command;int syncfd,syncwrite;};
static volatile sig_atomic_t owned_pid=-1;
static void die(const char *message){fprintf(stderr,"LINUX_ISOLATION_FAILED:%s:%s\n",message,strerror(errno));_exit(78);}
static void forward(int sig){if(owned_pid>0)kill(owned_pid,sig);}
static void forward_group(int sig){if(owned_pid>0)kill(-owned_pid,sig);}
static void signals(void(*handler)(int)){struct sigaction sa;memset(&sa,0,sizeof(sa));sa.sa_handler=handler;sigemptyset(&sa.sa_mask);sigaction(SIGTERM,&sa,NULL);sigaction(SIGINT,&sa,NULL);sigaction(SIGHUP,&sa,NULL);}
static int safe_absolute(const char *p){if(!p)return 0;size_t n=strlen(p);return n>1&&n<PATH_MAX&&p[0]=='/'&&!strstr(p,"/../")&&!strstr(p,"/./")&&(n<3||strcmp(p+n-3,"/.."));}
static void mkdirs(char *p){for(char *at=p+1;*at;at++){if(*at=='/'){*at=0;if(mkdir(p,0755)&&errno!=EEXIST)die("mkdir-parent");*at='/';}}if(mkdir(p,0755)&&errno!=EEXIST)die("mkdir");}
static void rooted(char out[PATH_MAX],const char *root,const char *target){if(!safe_absolute(target)||snprintf(out,PATH_MAX,"%s%s",root,target)>=PATH_MAX){errno=EINVAL;die("target-path");}}
static void bind_path(const char *root,const char *source,const char *target,int readonly){
 struct stat info;char destination[PATH_MAX],canonical[PATH_MAX];if(!realpath(source,canonical)||stat(canonical,&info))die("bind-source");rooted(destination,root,target);
 if(S_ISDIR(info.st_mode))mkdirs(destination);else if(S_ISREG(info.st_mode)||S_ISCHR(info.st_mode)){char parent[PATH_MAX];strcpy(parent,destination);*strrchr(parent,'/')=0;mkdirs(parent);int fd=open(destination,O_CREAT|O_EXCL|O_WRONLY|O_CLOEXEC,0600);if(fd<0&&errno!=EEXIST)die("bind-file");if(fd>=0)close(fd);}else{errno=EINVAL;die("bind-type");}
 /* Nonrecursive bind intentionally does not import host submounts. */
 if(mount(canonical,destination,NULL,MS_BIND,NULL))die("bind");
 if(readonly&&mount(NULL,destination,NULL,MS_BIND|MS_REMOUNT|MS_RDONLY|MS_NOSUID|MS_NODEV,NULL))die("bind-readonly");
}
static void loopback(void){int fd=socket(AF_INET,SOCK_DGRAM|SOCK_CLOEXEC,0);if(fd<0)die("loopback-socket");struct ifreq iface;memset(&iface,0,sizeof(iface));strcpy(iface.ifr_name,"lo");if(ioctl(fd,SIOCGIFFLAGS,&iface))die("loopback-get");iface.ifr_flags|=IFF_UP;if(ioctl(fd,SIOCSIFFLAGS,&iface))die("loopback-up");close(fd);}
#define DENY(n) BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,(n),0,1),BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ERRNO|EPERM)
static void filter(void){
#if defined(__x86_64__)
 const unsigned int arch=AUDIT_ARCH_X86_64;
#elif defined(__aarch64__)
 const unsigned int arch=AUDIT_ARCH_AARCH64;
#else
 errno=ENOTSUP;die("unsupported-seccomp-architecture");
#endif
 struct sock_filter rules[]={
 BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,arch)),BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,arch,1,0),BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_KILL_PROCESS),
 BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,nr)),
#ifdef __x86_64__
 BPF_JUMP(BPF_JMP|BPF_JSET|BPF_K,0x40000000,0,1),BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_KILL_PROCESS),
#endif
 DENY(SYS_setns),DENY(SYS_unshare),DENY(SYS_mount),DENY(SYS_umount2),DENY(SYS_pivot_root),DENY(SYS_chroot),DENY(SYS_ptrace),DENY(SYS_process_vm_readv),DENY(SYS_process_vm_writev),DENY(SYS_open_by_handle_at),DENY(SYS_keyctl),DENY(SYS_add_key),DENY(SYS_request_key),DENY(SYS_bpf),DENY(SYS_perf_event_open),DENY(SYS_reboot),DENY(SYS_swapon),DENY(SYS_swapoff),
#ifdef SYS_clone3
 BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,SYS_clone3,0,1),BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ERRNO|ENOSYS),
#endif
#ifdef SYS_open_tree
 DENY(SYS_open_tree),DENY(SYS_move_mount),DENY(SYS_fsopen),DENY(SYS_fsconfig),DENY(SYS_fsmount),
#endif
#ifdef SYS_mount_setattr
 DENY(SYS_mount_setattr),
#endif
 /* Threads/processes remain usable; new namespaces cannot weaken the root. */
 BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,SYS_clone,0,3),BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,args[0])),BPF_JUMP(BPF_JMP|BPF_JSET|BPF_K,CLONE_NEWUSER|CLONE_NEWNS|CLONE_NEWNET|CLONE_NEWPID|CLONE_NEWIPC|CLONE_NEWUTS,0,1),BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ERRNO|EPERM),
 BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ALLOW)};
 struct sock_fprog program={.len=(unsigned short)(sizeof(rules)/sizeof(rules[0])),.filter=rules};if(prctl(PR_SET_NO_NEW_PRIVS,1,0,0,0)||prctl(PR_SET_SECCOMP,SECCOMP_MODE_FILTER,&program))die("seccomp");
}
static void drop_caps(void){if(prctl(PR_SET_SECUREBITS,SECBIT_NOROOT|SECBIT_NOROOT_LOCKED|SECBIT_NO_SETUID_FIXUP|SECBIT_NO_SETUID_FIXUP_LOCKED))die("securebits");struct __user_cap_header_struct header={_LINUX_CAPABILITY_VERSION_3,0};struct __user_cap_data_struct data[2];memset(data,0,sizeof(data));if(syscall(SYS_capset,&header,data))die("drop-caps");}
static int child(void *opaque){
 struct launch *p=opaque;close(p->syncwrite);if(prctl(PR_SET_PDEATHSIG,SIGKILL))die("parent-death");char ack;if(read(p->syncfd,&ack,1)!=1||ack!='1')die("uid-map-handshake");close(p->syncfd);
 if(mount(NULL,"/",NULL,MS_REC|MS_PRIVATE,NULL))die("private-mounts");if(mount("tmpfs",p->rootfs,"tmpfs",MS_NOSUID|MS_NODEV,"mode=0755,size=64m"))die("rootfs");
 char target[PATH_MAX];rooted(target,p->rootfs,"/tmp");mkdirs(target);if(mount("tmpfs",target,"tmpfs",MS_NOSUID|MS_NODEV,"mode=1777,size=64m"))die("private-tmp");
 const char *system[]={"/usr/bin","/usr/sbin","/usr/lib","/usr/lib64","/bin","/sbin","/lib","/lib64","/usr/share/zoneinfo","/usr/share/fonts","/usr/share/fontconfig","/usr/share/mime","/usr/share/icu"};for(size_t i=0;i<sizeof(system)/sizeof(system[0]);i++){if(access(system[i],F_OK)==0)bind_path(p->rootfs,system[i],system[i],1);}
 for(int i=0;i<p->reads;i++)bind_path(p->rootfs,p->read[i].source,p->read[i].target,1);
 bind_path(p->rootfs,p->root,p->root,0);
 rooted(target,p->rootfs,"/proc");mkdirs(target);if(mount("proc",target,"proc",MS_NOSUID|MS_NODEV|MS_NOEXEC|MS_RDONLY,NULL))die("private-proc");
 rooted(target,p->rootfs,"/dev");mkdirs(target);if(mount("tmpfs",target,"tmpfs",MS_NOSUID,"mode=0755,size=8m"))die("private-dev");
 const char *devices[]={"/dev/null","/dev/zero","/dev/random","/dev/urandom"};for(size_t i=0;i<4;i++)bind_path(p->rootfs,devices[i],devices[i],0);
 rooted(target,p->rootfs,"/dev/shm");mkdirs(target);if(mount("tmpfs",target,"tmpfs",MS_NOSUID|MS_NODEV,"mode=1777,size=256m"))die("private-shm");
 char etc[PATH_MAX];rooted(etc,p->rootfs,"/etc");mkdirs(etc);
 const char *configs[]={"/etc/passwd","/etc/group","/etc/hosts","/etc/nsswitch.conf"};const char *contents[]={"root:x:0:0:Private harness:/tmp:/bin/sh\n","root:x:0:\n","127.0.0.1 localhost\n::1 localhost\n","passwd: files\ngroup: files\nhosts: files\n"};
 for(size_t i=0;i<4;i++){rooted(target,p->rootfs,configs[i]);int fd=open(target,O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC,0444);if(fd<0)die("private-etc");size_t n=strlen(contents[i]);if(write(fd,contents[i],n)!=(ssize_t)n)die("private-etc-write");close(fd);}
 loopback();if(mount(NULL,p->rootfs,NULL,MS_REMOUNT|MS_RDONLY|MS_NOSUID|MS_NODEV,NULL))die("readonly-root");if(chdir(p->rootfs)||chroot(".")||chdir(p->cwd))die("chroot");
 drop_caps();filter();
 pid_t task=fork();if(task<0)die("fork-command");if(!task){if(setsid()<0)die("setsid");
#ifdef SYS_close_range
 if(syscall(SYS_close_range,3,~0U,0))die("close-host-descriptors");
#else
 errno=ENOTSUP;die("close-range-required");
#endif
 execv(p->command[0],p->command);die("exec");}
 owned_pid=task;signals(forward_group);int status=0;for(;;){pid_t got=waitpid(-1,&status,0);if(got==task)break;if(got<0&&errno!=EINTR)die("wait-command");}
 int result=WIFEXITED(status)?WEXITSTATUS(status):128+WTERMSIG(status);kill(-1,SIGKILL);while(waitpid(-1,NULL,0)>0||errno==EINTR){}return result;
}
static void write_control(pid_t pid,const char *name,const char *text,int optional){char file[PATH_MAX];snprintf(file,sizeof(file),"/proc/%ld/%s",(long)pid,name);int fd=open(file,O_WRONLY|O_CLOEXEC);if(fd<0&&optional&&errno==ENOENT)return;if(fd<0)die(name);size_t length=strlen(text);if(write(fd,text,length)!=(ssize_t)length)die(name);close(fd);}
int main(int argc,char **argv){
 if(getuid()==0||getuid()!=geteuid()||getgid()!=getegid()){errno=EPERM;die("rootless-user-required");}
 if(argc<7){fputs("Usage: launcher ROOT ROOTFS CWD READCOUNT [SNAPSHOT TARGET]... -- COMMAND ARGS...\n",stderr);return 78;}
 struct launch p={.root=argv[1],.rootfs=argv[2],.cwd=argv[3]};char *end;long count=strtol(argv[4],&end,10);if(*end||count<1||count>MAX_READS){errno=EINVAL;die("read-count");}p.reads=(int)count;int cursor=5;
 for(int i=0;i<p.reads;i++){if(cursor+1>=argc)die("read-arguments");p.read[i]=(struct binding){argv[cursor],argv[cursor+1]};if(!safe_absolute(p.read[i].source)||!safe_absolute(p.read[i].target))die("read-path");cursor+=2;}
 if(cursor>=argc||strcmp(argv[cursor++],"--")||cursor>=argc||!safe_absolute(argv[cursor]))die("command");p.command=&argv[cursor];
 struct stat info;if(!safe_absolute(p.root)||!safe_absolute(p.rootfs)||!safe_absolute(p.cwd)||stat(p.root,&info)||!S_ISDIR(info.st_mode)||info.st_uid!=getuid()||(info.st_mode&077)){errno=EPERM;die("private-root");}if(stat(p.rootfs,&info)||!S_ISDIR(info.st_mode)||info.st_uid!=getuid()||(info.st_mode&077)){errno=EPERM;die("private-rootfs");}
 int sync[2];if(pipe2(sync,O_CLOEXEC))die("pipe");p.syncfd=sync[0];p.syncwrite=sync[1];void *stack=malloc(STACK_BYTES);if(!stack)die("stack");
 pid_t pid=clone(child,(char*)stack+STACK_BYTES,CLONE_NEWUSER|CLONE_NEWNS|CLONE_NEWNET|CLONE_NEWPID|CLONE_NEWIPC|CLONE_NEWUTS|SIGCHLD,&p);if(pid<0)die("namespaces-unavailable");fprintf(stderr,"LILKA_LINUX_NAMESPACE_PID=%ld\n",(long)pid);fflush(stderr);owned_pid=pid;signals(forward);close(sync[0]);
 char map[128];snprintf(map,sizeof(map),"0 %lu 1\n",(unsigned long)getuid());write_control(pid,"setgroups","deny",1);write_control(pid,"uid_map",map,0);snprintf(map,sizeof(map),"0 %lu 1\n",(unsigned long)getgid());write_control(pid,"gid_map",map,0);if(write(sync[1],"1",1)!=1)die("release-child");close(sync[1]);int status;while(waitpid(pid,&status,0)<0){if(errno!=EINTR)die("wait-namespace");}free(stack);return WIFEXITED(status)?WEXITSTATUS(status):128+WTERMSIG(status);
}
#endif
