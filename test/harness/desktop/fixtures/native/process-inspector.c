#include <libproc.h>
#include <sys/proc_info.h>
#include <sys/resource.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <mach/mach_time.h>

static unsigned long long cpu_nanoseconds(uint64_t ticks) {
  mach_timebase_info_data_t timebase;
  if (mach_timebase_info(&timebase) != KERN_SUCCESS || !timebase.denom) exit(3);
  return (unsigned long long)(((__uint128_t)ticks * timebase.numer) / timebase.denom);
}

int main(int argc, char **argv) {
  if (argc > 1 && strcmp(argv[1], "--resources") == 0) {
    if (strcmp(argv[1], "--resources") != 0 || argc > 34) return 2;
    for (int i = 2; i < argc; i++) {
      char *end = NULL;
      long candidate = strtol(argv[i], &end, 10);
      if (!end || *end || candidate <= 0 || candidate > INT32_MAX) return 2;
      pid_t pid = (pid_t)candidate;
      struct rusage_info_v4 usage;
      struct proc_bsdinfo identity;
      if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&usage) != 0 ||
          proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &identity, sizeof(identity)) != sizeof(identity)) {
        fprintf(stdout, "{\"pid\":%d,\"status\":\"error\",\"errno\":%d}\n", pid, errno);
        continue;
      }
      unsigned long long started = identity.pbi_start_tvsec * 1000000ULL + identity.pbi_start_tvusec;
      printf("{\"pid\":%d,\"status\":\"available\",\"startTime\":\"%024llu\",\"cpuUserNs\":%llu,\"cpuSystemNs\":%llu,\"rssBytes\":%llu,\"physicalFootprintBytes\":%llu}\n",
        pid, started, cpu_nanoseconds(usage.ri_user_time), cpu_nanoseconds(usage.ri_system_time), usage.ri_resident_size, usage.ri_phys_footprint);
    }
    return 0;
  }
  if (argc != 1 && !(argc == 3 && strcmp(argv[1], "-axo") == 0 && strcmp(argv[2], "pid=,ppid=,pgid=,lstart=,stat=") == 0)) return 2;
  pid_t pids[65536];
  int count = proc_listallpids(pids, sizeof(pids));
  if (count <= 0 || count >= 65536) return 2;
  for (int i = 0; i < count; i++) {
    struct proc_bsdinfo identity;
    if (proc_pidinfo(pids[i], PROC_PIDTBSDINFO, 0, &identity, sizeof(identity)) != sizeof(identity)) continue;
    unsigned long long started = identity.pbi_start_tvsec * 1000000ULL + identity.pbi_start_tvusec;
    printf("%u %u %u %024llu %c\n", identity.pbi_pid, identity.pbi_ppid, identity.pbi_pgid, started, identity.pbi_status == 5 ? 'Z' : 'R');
  }
  return 0;
}
