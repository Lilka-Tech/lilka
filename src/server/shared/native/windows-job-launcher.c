/* Windows-only ownership launcher. No provider instruction executes before job assignment.
 * Build with the Windows SDK; a non-Windows stub is intentionally not supplied. */
#ifndef _WIN32
#error This launcher requires a real Windows SDK target
#endif
#define _WIN32_WINNT 0x0602
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <sddl.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>
#include <string.h>

#define CONNECT_MS 10000
#define EXIT_MS 5000
static HANDLE pipe_handle=INVALID_HANDLE_VALUE, parent_handle=NULL, root_handle=NULL;
static const wchar_t *token;
static DWORD root_pid=0;
static int assigned=0;
static int attributes_initialized=0;
static int write_frame(const char *type, DWORD code, const char *stage) {
  char nonce[80], data[512]; DWORD bytes=0; OVERLAPPED ov={0};
  if(!WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,token,-1,nonce,sizeof(nonce),NULL,NULL))return 0;
  int size=_snprintf_s(data,sizeof(data),_TRUNCATE,"{\"type\":\"%s\",\"nonce\":\"%s\",\"ownerPid\":%lu,\"providerPid\":%lu,\"activeProcesses\":%d,\"directExited\":%s,\"code\":%lu,\"stage\":\"%s\"}\n",type,nonce,GetCurrentProcessId(),root_pid,!strcmp(type,"empty")?0:1,!strcmp(type,"empty")?"true":"false",code,stage);
  if(size<0)return 0; ov.hEvent=CreateEventW(NULL,TRUE,FALSE,NULL);if(!ov.hEvent)return 0;
  BOOL ok=WriteFile(pipe_handle,data,(DWORD)size,&bytes,&ov);
  if(!ok&&GetLastError()==ERROR_IO_PENDING){if(WaitForSingleObject(ov.hEvent,2000)==WAIT_OBJECT_0)ok=GetOverlappedResult(pipe_handle,&ov,&bytes,FALSE);else{CancelIoEx(pipe_handle,&ov);GetOverlappedResult(pipe_handle,&ov,&bytes,TRUE);}}
  CloseHandle(ov.hEvent);return ok&&bytes==(DWORD)size;
}
/* Bounded ASCII commands. Return 2 for provider exit, 3 for parent exit. */
static int read_command(char *line,DWORD timeout) {
  DWORD length=0;ULONGLONG deadline=GetTickCount64()+timeout;
  while(length<127){OVERLAPPED ov={0};char c=0;DWORD got=0;ov.hEvent=CreateEventW(NULL,TRUE,FALSE,NULL);if(!ov.hEvent)return 0;
    BOOL ok=ReadFile(pipe_handle,&c,1,&got,&ov);int result=0;
    if(!ok&&GetLastError()==ERROR_IO_PENDING){HANDLE waits[3]={ov.hEvent,parent_handle,root_handle};DWORD count=root_handle?3:2;
      ULONGLONG now=GetTickCount64();DWORD wait=WaitForMultipleObjects(count,waits,FALSE,now<deadline?(DWORD)(deadline-now):0);
      if(wait==WAIT_OBJECT_0)ok=GetOverlappedResult(pipe_handle,&ov,&got,FALSE);
      else {result=wait==WAIT_OBJECT_0+1?3:wait==WAIT_OBJECT_0+2?2:0;CancelIoEx(pipe_handle,&ov);GetOverlappedResult(pipe_handle,&ov,&got,TRUE);}
    }
    CloseHandle(ov.hEvent);if(!ok||got!=1)return result;
    if(c=='\n'){line[length]=0;return 1;}if(c<' '||c>126)return 0;line[length++]=c;
  }return 0;
}
static int connect_owned_pipe(HANDLE parent,DWORD parent_pid){
  OVERLAPPED ov={0};ov.hEvent=CreateEventW(NULL,TRUE,FALSE,NULL);if(!ov.hEvent)return 0;
  BOOL ok=ConnectNamedPipe(pipe_handle,&ov);DWORD error=ok?ERROR_SUCCESS:GetLastError();
  if(error==ERROR_PIPE_CONNECTED)ok=TRUE;
  else if(error==ERROR_IO_PENDING){HANDLE waits[2]={ov.hEvent,parent};if(WaitForMultipleObjects(2,waits,FALSE,CONNECT_MS)==WAIT_OBJECT_0){DWORD bytes;ok=GetOverlappedResult(pipe_handle,&ov,&bytes,FALSE);}else{CancelIoEx(pipe_handle,&ov);DWORD bytes;GetOverlappedResult(pipe_handle,&ov,&bytes,TRUE);}}
  CloseHandle(ov.hEvent);ULONG client=0;return ok&&GetNamedPipeClientProcessId(pipe_handle,&client)&&client==parent_pid;
}
static int empty_job(HANDLE job,HANDLE port){
  if(root_handle&&!assigned){TerminateProcess(root_handle,125);if(WaitForSingleObject(root_handle,EXIT_MS)!=WAIT_OBJECT_0)return 0;}
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION count={0};
  if(!QueryInformationJobObject(job,JobObjectBasicAccountingInformation,&count,sizeof(count),NULL))return 0;
  if(count.ActiveProcesses&&!TerminateJobObject(job,125))return 0;
  ULONGLONG deadline=GetTickCount64()+EXIT_MS;
  do{if(!QueryInformationJobObject(job,JobObjectBasicAccountingInformation,&count,sizeof(count),NULL))return 0;
    if(!count.ActiveProcesses&&(!root_handle||WaitForSingleObject(root_handle,0)==WAIT_OBJECT_0))return 1;
    DWORD message;ULONG_PTR key;LPOVERLAPPED overlapped;GetQueuedCompletionStatus(port,&message,&key,&overlapped,50);
  }while(GetTickCount64()<deadline);return 0;
}
/* Windows CRT argv quoting. The application path is independently resolved. */
static wchar_t *command_line(int argc,wchar_t **argv,int first){
  size_t capacity=32767,at=0;wchar_t *out=calloc(capacity,sizeof(wchar_t));if(!out)return NULL;
  for(int i=first;i<argc;i++){if(i>first)out[at++]=L' ';if(at+2>=capacity)goto fail;out[at++]=L'"';
    const wchar_t *p=argv[i];while(*p){size_t slashes=0;while(*p==L'\\'){slashes++;p++;}
      size_t copies=(*p==L'"'||!*p)?slashes*2:slashes;
      if(at+copies+3>=capacity)goto fail;while(copies--)out[at++]=L'\\';
      if(*p==L'"')out[at++]=L'\\';if(*p)out[at++]=*p++;
    }out[at++]=L'"';
  }out[at]=0;return out;
fail:free(out);return NULL;
}
int wmain(int argc,wchar_t **argv){
  if(argc<5||argc>133||wcslen(argv[1])>200||wcsncmp(argv[1],L"\\\\.\\pipe\\lilka-job-",19)!=0||wcslen(argv[2])!=64)return 120;
  for(int i=0;i<64;i++)if(!((argv[2][i]>=L'0'&&argv[2][i]<=L'9')||(argv[2][i]>=L'a'&&argv[2][i]<=L'f')))return 120;
  token=argv[2];wchar_t *end;unsigned long parent_pid=wcstoul(argv[3],&end,10);if(*end||!parent_pid)return 120;
  parent_handle=OpenProcess(SYNCHRONIZE,FALSE,parent_pid);if(!parent_handle)return 121;
  HANDLE access=NULL;DWORD needed=0;PTOKEN_USER user=NULL;LPWSTR sid=NULL;PSECURITY_DESCRIPTOR sd=NULL;HANDLE job=NULL,port=NULL;PROCESS_INFORMATION child={0};LPPROC_THREAD_ATTRIBUTE_LIST attrs=NULL;HANDLE stdio[3]={NULL,NULL,NULL};wchar_t *command=NULL;int result=122;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&access))goto cleanup;
  GetTokenInformation(access,TokenUser,NULL,0,&needed);user=malloc(needed);if(!user||!GetTokenInformation(access,TokenUser,user,needed,&needed)||!ConvertSidToStringSidW(user->User.Sid,&sid))goto cleanup;
  wchar_t descriptor[256];if(_snwprintf_s(descriptor,256,_TRUNCATE,L"D:P(A;;GA;;;%s)",sid)<0||!ConvertStringSecurityDescriptorToSecurityDescriptorW(descriptor,SDDL_REVISION_1,&sd,NULL))goto cleanup;
  SECURITY_ATTRIBUTES security={sizeof(security),sd,FALSE};
  pipe_handle=CreateNamedPipeW(argv[1],PIPE_ACCESS_DUPLEX|FILE_FLAG_OVERLAPPED|FILE_FLAG_FIRST_PIPE_INSTANCE,PIPE_TYPE_BYTE|PIPE_READMODE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,4096,4096,0,&security);
  if(pipe_handle==INVALID_HANDLE_VALUE||!connect_owned_pipe(parent_handle,parent_pid))goto cleanup;
  job=CreateJobObjectW(NULL,NULL);port=CreateIoCompletionPort(INVALID_HANDLE_VALUE,NULL,0,1);if(!job||!port)goto fail;
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits={0};limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  JOBOBJECT_ASSOCIATE_COMPLETION_PORT association={job,port};
  if(!SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits,sizeof(limits))||!SetInformationJobObject(job,JobObjectAssociateCompletionPortInformation,&association,sizeof(association)))goto fail;
  command=command_line(argc,argv,4);if(!command)goto fail;
  wchar_t executable[32768];DWORD path_size=SearchPathW(NULL,argv[4],L".exe",32768,executable,NULL);if(!path_size||path_size>=32768)goto fail;
  STARTUPINFOEXW start={0};start.StartupInfo.cb=sizeof(start);start.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
  DWORD handles[3]={STD_INPUT_HANDLE,STD_OUTPUT_HANDLE,STD_ERROR_HANDLE};
  for(int i=0;i<3;i++)if(!DuplicateHandle(GetCurrentProcess(),GetStdHandle(handles[i]),GetCurrentProcess(),&stdio[i],0,TRUE,DUPLICATE_SAME_ACCESS))goto fail;
  start.StartupInfo.hStdInput=stdio[0];start.StartupInfo.hStdOutput=stdio[1];start.StartupInfo.hStdError=stdio[2];
  SIZE_T attribute_size=0;InitializeProcThreadAttributeList(NULL,1,0,&attribute_size);attrs=malloc(attribute_size);
  if(!attrs||!InitializeProcThreadAttributeList(attrs,1,0,&attribute_size))goto fail;
  attributes_initialized=1;
  if(!UpdateProcThreadAttribute(attrs,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,stdio,sizeof(stdio),NULL,NULL))goto fail;
  start.lpAttributeList=attrs;
  if(!CreateProcessW(executable,command,NULL,NULL,TRUE,CREATE_SUSPENDED|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT|CREATE_NO_WINDOW,NULL,NULL,&start.StartupInfo,&child))goto fail;
  root_handle=child.hProcess;root_pid=child.dwProcessId;
  if(!AssignProcessToJobObject(job,child.hProcess))goto fail;
  assigned=1;
  if(!write_frame("ready",0,"assigned-suspended"))goto fail;
  char line[128],expected[128];char ascii_token[80];WideCharToMultiByte(CP_UTF8,0,token,-1,ascii_token,80,NULL,NULL);_snprintf_s(expected,128,_TRUNCATE,"START %s",ascii_token);
  if(read_command(line,CONNECT_MS)!=1||strcmp(line,expected))goto terminate;
  if(WaitForSingleObject(parent_handle,0)!=WAIT_TIMEOUT)goto terminate;
  if(ResumeThread(child.hThread)!=1)goto fail;
  if(!write_frame("started",0,"resumed"))goto terminate;
  /* A command, provider exit, pipe EOF, timeout or parent death all terminate the job. */
  read_command(line,INFINITE);
terminate:
  if(empty_job(job,port)){write_frame("empty",0,"job-empty");result=0;}else result=124;
  goto cleanup;
fail:
  {DWORD code=GetLastError();write_frame("failure",code,"native-setup");if(job&&port&&empty_job(job,port)){write_frame("empty",0,"job-empty");result=0;}}
cleanup:
  /* Closing the sole non-inherited job handle is a final kill-on-close failsafe,
   * not an acknowledgement of observed emptiness. Never fabricate an empty frame. */
  if(job)CloseHandle(job);if(root_handle)CloseHandle(root_handle);if(child.hThread)CloseHandle(child.hThread);if(port)CloseHandle(port);
  if(attrs){if(attributes_initialized)DeleteProcThreadAttributeList(attrs);free(attrs);}for(int i=0;i<3;i++)if(stdio[i])CloseHandle(stdio[i]);
  if(pipe_handle!=INVALID_HANDLE_VALUE)CloseHandle(pipe_handle);if(parent_handle)CloseHandle(parent_handle);if(access)CloseHandle(access);if(sid)LocalFree(sid);if(sd)LocalFree(sd);free(user);free(command);return result;
}
