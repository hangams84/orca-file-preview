Common-emitter amplifier (ngspice netlist with a .control script)
VCC vcc 0 DC 12
VIN in 0 DC 0 AC 1 SIN(0 10m 1k)
CIN in b 10u
R1 vcc b 47k
R2 b 0 10k
RC vcc c 4.7k
RE e 0 1k
CE e 0 100u
Q1 c b e QNPN
COUT c out 10u
RL out 0 10k
.model QNPN NPN(IS=1e-14 BF=200 VAF=100 CJE=8p CJC=3p TF=0.4n TR=50n)
.control
op
print v(b) v(c) v(e)
ac dec 20 10 100meg
tran 10u 5m
plot v(out)
.endc
.end
