(module
  (import "env" "memory" (memory 1))
  (func (export "dot") (param $a i32) (param $b i32) (result f64)
    (local $i i32) (local $sum f64)
    (loop $next
      (local.set $sum (f64.add (local.get $sum)
        (f64.mul
          (f64.promote_f32 (f32.load (i32.add (local.get $a) (local.get $i))))
          (f64.promote_f32 (f32.load (i32.add (local.get $b) (local.get $i)))))))
      (local.set $i (i32.add (local.get $i) (i32.const 4)))
      (br_if $next (i32.lt_u (local.get $i) (i32.const 1536))))
    (local.get $sum)))
