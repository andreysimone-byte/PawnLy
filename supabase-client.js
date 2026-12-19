import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = "https://lefkjmvsywlkjpcztlot.supabase.co";
const supabasePublishableKey = "sb_publishable_OV56Nu8y-iicv4zk4H_z_A_3XI2SnMr";

export const supabase = createClient(supabaseUrl, supabasePublishableKey);
