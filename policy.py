"""本地管理员 CLI，评估报告由外部验证流程提供。"""
import sys,json
from supply import connect,log,enc
def manage(c,op,ver='',report=None):
    active=c.execute("SELECT * FROM policy WHERE status='active'").fetchone()
    if op=='feedback':
        return [dict(r) for r in c.execute("SELECT * FROM event WHERE kind IN ('feedback','execution','quality','failure')")]
    if op=='propose':
        if type(report.get('reuse'))!=bool or not report.get('estimator'):raise ValueError('需要 reuse、estimator')
        c.execute('INSERT INTO policy VALUES(?,?,?)',(ver,enc(report),'candidate'))
    else:
        r=c.execute('SELECT * FROM policy WHERE ver=?',(ver,)).fetchone()
        if not r:raise ValueError('无此版本')
        if op=='evaluate' and r['status']=='candidate':
            if report['version']!=ver:raise ValueError('版本不符')
            passed=all(report.get(x) is True for x in ('development','validation','quality','cost','security'))
            c.execute('UPDATE policy SET status=? WHERE ver=?',('verified' if passed else 'rejected',ver))
        elif (op,r['status']) in [('publish','verified'),('rollback','archived')]:
            c.execute("UPDATE policy SET status='archived' WHERE status='active'")
            c.execute("UPDATE policy SET status='active' WHERE ver=?",(ver,))
        else:raise ValueError('未通过门禁或状态错误')
    log(c,'policy',op,dict(previous=active['ver'],version=ver,evidence=report))
    return '已登记'
if __name__=='__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    with connect() as c:print(manage(c,*sys.argv[1:3],report=json.load(open(sys.argv[3],encoding='utf8')) if len(sys.argv)>3 else None))
