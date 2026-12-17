extends Control

func _draw() -> void:
	var r := size.x/44.0
	draw_set_transform(Vector2(22,22)*r, -0.48, Vector2(r,r))
	draw_circle(Vector2.ZERO,21,Color("123e35"),true,-1,true)
	var c := Color("abedb2")
	draw_circle(Vector2(-5,3),8,c,true,-1,true)
	draw_circle(Vector2(5,3),8,c,true,-1,true)
	draw_circle(Vector2(-5,2),1.6,Color("123e35"),true,-1,true)
	draw_circle(Vector2(5,2),1.6,Color("123e35"),true,-1,true)
	draw_line(Vector2.ZERO,Vector2(0,-8),c,2.2,true)
	draw_set_transform(Vector2(29,10)*r,-0.8,Vector2(1.6,0.83)*r)
	draw_circle(Vector2.ZERO,3.5,Color("ffb16d"),true,-1,true)
